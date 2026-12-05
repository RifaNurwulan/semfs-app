import json
import logging
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from urllib.parse import quote

import psycopg2
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response, StreamingResponse
from psycopg2.extras import RealDictCursor

from ..config import DATABASE_URL
from ..database import get_db
from ..deps import get_current_user
from ..reporting import csv_line, render_pdf

router = APIRouter(prefix="/exports", tags=["Export"])
log = logging.getLogger(__name__)
CSV_ROW_LIMIT = 10_000
PDF_ROW_LIMIT = 1_000
REPORT_METRICS = {
    "energy": ("energy", "Konsumsi Energi (kWh)"),
    "tegangan": ("tegangan", "Tegangan (V)"),
    "arus": ("arus", "Arus (A)"),
    "daya": ("daya", "Daya (W)"),
    "frekuensi": ("frekuensi", "Frekuensi (Hz)"),
    "power_factor": ("power_factor", "Power Factor"),
    "temperatur": ("temperatur", "Temperatur (°C)"),
    "efisiensi": ("efisiensi", "Efisiensi (%)"),
}
REPORT_COLUMNS = ("time", "device_id")


def _selected_columns(metrics: list[str]) -> tuple[tuple[str, ...], tuple[str, ...]]:
    if not metrics or len(metrics) > len(REPORT_METRICS) or len(set(metrics)) != len(metrics):
        raise HTTPException(status_code=422, detail="Pilih 1-8 parameter laporan yang berbeda")
    if any(metric not in REPORT_METRICS for metric in metrics):
        raise HTTPException(status_code=422, detail="Parameter laporan tidak dikenal")
    return (
        REPORT_COLUMNS + tuple(REPORT_METRICS[metric][0] for metric in metrics),
        ("Waktu", "Device ID") + tuple(REPORT_METRICS[metric][1] for metric in metrics),
    )


def _validated_range(start_time: datetime, end_time: datetime) -> tuple[datetime, datetime]:
    if start_time.tzinfo is None:
        start_time = start_time.replace(tzinfo=timezone.utc)
    if end_time.tzinfo is None:
        end_time = end_time.replace(tzinfo=timezone.utc)
    if start_time >= end_time or end_time - start_time > timedelta(days=366):
        raise HTTPException(status_code=422, detail="Rentang waktu harus valid dan maksimal 366 hari")
    return start_time, end_time


def _report_summary(
    conn,
    start_time: datetime,
    end_time: datetime,
    device_id: str | None,
) -> dict:
    with conn.cursor() as cur:
        cur.execute("SELECT price_per_kwh FROM system_settings WHERE id = 1")
        tariff = cur.fetchone()
        if tariff is None:
            raise HTTPException(status_code=503, detail="Pengaturan tarif belum tersedia.")
        price_per_kwh = float(tariff["price_per_kwh"])

        cur.execute(
            """
            WITH filtered AS (
                SELECT er.device_id, pm.device_name, pm.location, er.time,
                       er.energy, er.daya, er.tegangan, er.arus, er.power_factor
                FROM energy_readings AS er
                JOIN power_meters AS pm ON pm.device_id = er.device_id
                WHERE er.time >= %s AND er.time < %s
                  AND (%s::text IS NULL OR er.device_id = %s)
            ),
            device_stats AS (
                SELECT device_id,
                       MAX(device_name) AS device_name,
                       MAX(location) AS location,
                       COUNT(*)::bigint AS sample_count,
                       AVG(daya) AS avg_power_w,
                       MAX(daya) AS peak_power_w,
                       AVG(tegangan) AS avg_voltage_v,
                       AVG(arus) AS avg_current_a,
                       AVG(power_factor) AS avg_power_factor
                FROM filtered
                GROUP BY device_id
            )
            SELECT stats.*,
                   first_reading.energy AS first_energy,
                   last_reading.energy AS last_energy
            FROM device_stats AS stats
            LEFT JOIN LATERAL (
                SELECT energy FROM filtered
                WHERE device_id = stats.device_id AND energy IS NOT NULL
                ORDER BY time ASC LIMIT 1
            ) AS first_reading ON TRUE
            LEFT JOIN LATERAL (
                SELECT energy FROM filtered
                WHERE device_id = stats.device_id AND energy IS NOT NULL
                ORDER BY time DESC LIMIT 1
            ) AS last_reading ON TRUE
            ORDER BY stats.device_id
            """,
            (start_time, end_time, device_id, device_id),
        )
        rows = cur.fetchall()

    devices = []
    for row in rows:
        first_energy = row["first_energy"]
        last_energy = row["last_energy"]
        energy_kwh = (
            max(float(last_energy) - float(first_energy), 0.0)
            if first_energy is not None and last_energy is not None
            else 0.0
        )
        devices.append({
            "device_id": row["device_id"],
            "device_name": row["device_name"],
            "location": row["location"],
            "sample_count": int(row["sample_count"]),
            "avg_power_w": float(row["avg_power_w"]) if row["avg_power_w"] is not None else None,
            "peak_power_w": float(row["peak_power_w"]) if row["peak_power_w"] is not None else None,
            "avg_voltage_v": float(row["avg_voltage_v"]) if row["avg_voltage_v"] is not None else None,
            "avg_current_a": float(row["avg_current_a"]) if row["avg_current_a"] is not None else None,
            "avg_power_factor": float(row["avg_power_factor"]) if row["avg_power_factor"] is not None else None,
            "energy_kwh": round(energy_kwh, 3),
            "cost": round(energy_kwh * price_per_kwh, 2),
        })

    return {
        "period_start": start_time.isoformat(),
        "period_end": end_time.isoformat(),
        "device_id": device_id,
        "price_per_kwh": price_per_kwh,
        "total_energy_kwh": round(sum(item["energy_kwh"] for item in devices), 3),
        "total_cost": round(sum(item["cost"] for item in devices), 2),
        "total_samples": sum(item["sample_count"] for item in devices),
        "devices": devices,
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }


def _insert_export_log(
    user_id: int,
    file_format: str,
    start_time: datetime,
    end_time: datetime,
    device_id: str | None,
    filename: str | None,
    row_count: int,
    status: str,
) -> None:
    conn = None
    try:
        conn = psycopg2.connect(DATABASE_URL)
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO export_history
                    (performed_by, format, period_start, period_end, device_id, filename, row_count, status)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    user_id,
                    file_format,
                    start_time,
                    end_time,
                    device_id,
                    filename or f"laporan-energi-{start_time:%Y%m%d}-{end_time:%Y%m%d}.{file_format}",
                    row_count,
                    status,
                ),
            )
        conn.commit()
    except psycopg2.Error:
        if conn is not None:
            conn.rollback()
        log.exception("Could not save export history")
        raise
    finally:
        if conn is not None:
            conn.close()


def _stream_csv(
    user_id: int,
    start_time: datetime,
    end_time: datetime,
    device_id: str | None,
    columns: tuple[str, ...],
    headers: tuple[str, ...],
    filename: str | None = None,
):
    conn = psycopg2.connect(DATABASE_URL, cursor_factory=RealDictCursor)
    cursor = None
    row_count = 0
    succeeded = False
    try:
        cursor = conn.cursor(name="energy_export")
        cursor.itersize = 500
        cursor.execute(
            f"""
            SELECT {", ".join(columns)}
            FROM energy_readings
            WHERE time >= %s AND time < %s
              AND (%s::text IS NULL OR device_id = %s)
            ORDER BY time, device_id
            LIMIT %s
            """,
            (start_time, end_time, device_id, device_id, CSV_ROW_LIMIT),
        )
        yield csv_line(headers)
        while rows := cursor.fetchmany(500):
            for row in rows:
                row_count += 1
                yield csv_line(row[column] for column in columns)
        succeeded = True
    finally:
        if cursor is not None:
            cursor.close()
        conn.close()
        _insert_export_log(
            user_id, "csv", start_time, end_time, device_id, filename,
            row_count, "success" if succeeded else "failed",
        )


def _json_default(value):
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, Decimal):
        return float(value)
    raise TypeError(f"Object of type {type(value).__name__} is not JSON serializable")


def _stream_json(
    user_id: int,
    start_time: datetime,
    end_time: datetime,
    device_id: str | None,
    columns: tuple[str, ...],
    filename: str | None = None,
):
    conn = psycopg2.connect(DATABASE_URL, cursor_factory=RealDictCursor)
    cursor = None
    row_count = 0
    succeeded = False
    try:
        cursor = conn.cursor(name="energy_export_json")
        cursor.itersize = 500
        cursor.execute(
            f"""
            SELECT {", ".join(columns)}
            FROM energy_readings
            WHERE time >= %s AND time < %s
              AND (%s::text IS NULL OR device_id = %s)
            ORDER BY time, device_id
            LIMIT %s
            """,
            (start_time, end_time, device_id, device_id, CSV_ROW_LIMIT),
        )
        yield "["
        first = True
        while rows := cursor.fetchmany(500):
            for row in rows:
                row_count += 1
                if not first:
                    yield ","
                yield json.dumps(dict(row), ensure_ascii=False, default=_json_default)
                first = False
        yield "]"
        succeeded = True
    finally:
        if cursor is not None:
            cursor.close()
        conn.close()
        _insert_export_log(
            user_id, "json", start_time, end_time, device_id, filename,
            row_count, "success" if succeeded else "failed",
        )


@router.get("/summary")
def export_summary(
    start_time: datetime = Query(...),
    end_time: datetime = Query(...),
    device_id: str | None = Query(None, min_length=2, max_length=50),
    user=Depends(get_current_user),
    conn=Depends(get_db),
):
    start_time, end_time = _validated_range(start_time, end_time)
    return _report_summary(conn, start_time, end_time, device_id)


@router.get("/history")
def export_history(
    limit: int = Query(10, ge=1, le=100),
    offset: int = Query(0, ge=0, le=100_000),
    user=Depends(get_current_user),
    conn=Depends(get_db),
):
    if user["role"] == "admin":
        where_clause = ""
        params = (limit, offset)
    else:
        where_clause = "WHERE history.performed_by = %s"
        params = (user["id"], limit, offset)

    with conn.cursor() as cur:
        cur.execute(
            f"""
            SELECT history.id, history.format, history.period_start, history.period_end,
                   history.device_id, history.filename, history.row_count, history.status,
                   history.exported_at, users.username AS performed_by
            FROM export_history AS history
            LEFT JOIN users ON users.id = history.performed_by
            {where_clause}
            ORDER BY history.exported_at DESC, history.id DESC
            LIMIT %s OFFSET %s
            """,
            params,
        )
        return cur.fetchall()


@router.get("/energy.csv")
def export_csv(
    start_time: datetime = Query(...),
    end_time: datetime = Query(...),
    device_id: str | None = Query(None, min_length=2, max_length=50),
    metrics: list[str] = Query(["energy", "tegangan", "arus"]),
    user=Depends(get_current_user),
):
    start_time, end_time = _validated_range(start_time, end_time)
    columns, headers = _selected_columns(metrics)
    filename = f"laporan-energi-{start_time:%Y%m%d}-{end_time:%Y%m%d}.csv"
    return StreamingResponse(
        _stream_csv(user["id"], start_time, end_time, device_id, columns, headers, filename),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{quote(filename)}"'},
    )


@router.get("/energy.json")
def export_json(
    start_time: datetime = Query(...),
    end_time: datetime = Query(...),
    device_id: str | None = Query(None, min_length=2, max_length=50),
    metrics: list[str] = Query(["energy", "tegangan", "arus"]),
    user=Depends(get_current_user),
):
    start_time, end_time = _validated_range(start_time, end_time)
    columns, _ = _selected_columns(metrics)
    filename = f"laporan-energi-{start_time:%Y%m%d}-{end_time:%Y%m%d}.json"
    return StreamingResponse(
        _stream_json(user["id"], start_time, end_time, device_id, columns, filename),
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="{quote(filename)}"'},
    )


@router.get("/energy.pdf")
def export_pdf(
    start_time: datetime = Query(...),
    end_time: datetime = Query(...),
    device_id: str | None = Query(None, min_length=2, max_length=50),
    metrics: list[str] = Query(["energy", "tegangan", "arus"]),
    user=Depends(get_current_user),
):
    start_time, end_time = _validated_range(start_time, end_time)
    columns, headers = _selected_columns(metrics)
    conn = psycopg2.connect(DATABASE_URL, cursor_factory=RealDictCursor)
    try:
        with conn.cursor() as cur:
            cur.execute(
                f"""
                SELECT {", ".join(columns)}
                FROM energy_readings
                WHERE time >= %s AND time < %s
                  AND (%s::text IS NULL OR device_id = %s)
                ORDER BY time, device_id
                LIMIT %s
                """,
                (start_time, end_time, device_id, device_id, PDF_ROW_LIMIT),
            )
            rows = cur.fetchall()
    finally:
        conn.close()

    lines = [
        "Laporan Energi SEMFS",
        f"Periode: {start_time.isoformat()} - {end_time.isoformat()}",
        f"Perangkat: {device_id or 'Semua'}",
        " | ".join(headers),
    ]
    lines.extend(" | ".join(str(row[column] if row[column] is not None else "-") for column in columns)
                 for row in rows)
    pdf = render_pdf(lines)
    filename = f"laporan-energi-{start_time:%Y%m%d}-{end_time:%Y%m%d}.pdf"
    _insert_export_log(user["id"], "pdf", start_time, end_time, device_id, filename, len(rows), "success")
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{quote(filename)}"'},
    )
