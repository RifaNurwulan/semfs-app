"""Endpoint Ekspor & Laporan energi (CSV, JSON, PDF)."""

import csv
import io
import json
from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import Response

from ..audit import client_ip, record
from ..database import get_db
from ..deps import get_current_user

router = APIRouter(prefix="/export", tags=["Export"])

LOCAL_TZ = timezone(timedelta(hours=7), name="Asia/Jakarta")
MAX_DAYS = 92          # batas rentang waktu per ekspor
MAX_ROWS = 200_000     # batas baris per ekspor

DATA_COLUMNS = [
    "time", "device_id", "device_name", "arus", "tegangan",
    "daya", "energy", "power_factor", "frekuensi",
]


# ---------------------------------------------------------------- helper
def _to_local(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=LOCAL_TZ)
    return dt.astimezone(LOCAL_TZ)


def _validate_range(start: datetime, end: datetime) -> tuple[datetime, datetime]:
    start, end = _to_local(start), _to_local(end)
    if start > end:
        raise HTTPException(status_code=422, detail="Waktu awal tidak boleh melewati waktu akhir")
    if end - start > timedelta(days=MAX_DAYS):
        raise HTTPException(status_code=422, detail=f"Rentang waktu maksimal {MAX_DAYS} hari")
    return start, end


def _device_filter(device_id: str | None) -> tuple[str, tuple]:
    return ("AND er.device_id = %s", (device_id,)) if device_id else ("", ())


def _fmt_time(dt: datetime) -> str:
    return dt.astimezone(LOCAL_TZ).strftime("%Y-%m-%d %H:%M:%S")


def _filename(ext: str, prefix: str, device_id: str | None, start: datetime, end: datetime) -> str:
    return f"{prefix}_{device_id or 'semua'}_{start:%Y%m%d}-{end:%Y%m%d}.{ext}"


def _log_export(conn, user, fmt, start, end, device_id, filename, row_count, request: Request):
    """Catat ke export_history + audit_logs (satu transaksi)."""
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO export_history
                (performed_by, format, period_start, period_end, device_id,
                 filename, row_count, status, ip)
            VALUES (%s, %s, %s, %s, %s, %s, %s, 'success', %s)
            """,
            (user["id"], fmt, start, end, device_id, filename, row_count, client_ip(request)),
        )
    record(conn, "export_data", user=user, entity="export", entity_id=filename,
           detail=f"{fmt}, {row_count} baris", request=request)
    conn.commit()


def _fetch_readings(conn, start, end, device_id) -> list[dict]:
    flt, flt_params = _device_filter(device_id)
    with conn.cursor() as cur:
        cur.execute(
            f"""
            SELECT er.time, er.device_id, pm.device_name, er.arus, er.tegangan,
                   er.daya, er.energy, er.power_factor, er.frekuensi
            FROM energy_readings er
            JOIN power_meters pm ON pm.device_id = er.device_id
            WHERE er.time >= %s AND er.time <= %s {flt}
            ORDER BY er.time, er.device_id
            LIMIT %s
            """,
            (start, end, *flt_params, MAX_ROWS + 1),
        )
        rows = cur.fetchall()
    if len(rows) > MAX_ROWS:
        raise HTTPException(
            status_code=413,
            detail=f"Data melebihi {MAX_ROWS:,} baris. Persempit rentang waktu atau pilih satu device.",
        )
    return rows


def _build_summary(conn, start, end, device_id) -> dict:
    flt, flt_params = _device_filter(device_id)
    with conn.cursor() as cur:
        cur.execute("SELECT price_per_kwh FROM system_settings WHERE id = 1")
        row = cur.fetchone()
        price = float(row["price_per_kwh"]) if row else 0.0

        cur.execute(
            f"""
            SELECT er.device_id, pm.device_name, pm.location,
                   COUNT(*)                          AS sample_count,
                   AVG(er.daya)                      AS avg_power_w,
                   MAX(er.daya)                      AS peak_power_w,
                   AVG(er.tegangan)                  AS avg_voltage_v,
                   AVG(er.arus)                      AS avg_current_a,
                   AVG(er.power_factor)              AS avg_power_factor,
                   GREATEST(MAX(er.energy) - MIN(er.energy), 0) AS energy_kwh
            FROM energy_readings er
            JOIN power_meters pm ON pm.device_id = er.device_id
            WHERE er.time >= %s AND er.time <= %s {flt}
            GROUP BY er.device_id, pm.device_name, pm.location
            ORDER BY er.device_id
            """,
            (start, end, *flt_params),
        )
        rows = cur.fetchall()

    def r(v, n=2):
        return None if v is None else round(float(v), n)

    devices = []
    for d in rows:
        kwh = r(d["energy_kwh"], 3) or 0.0
        devices.append({
            "device_id": d["device_id"],
            "device_name": d["device_name"],
            "location": d["location"],
            "sample_count": int(d["sample_count"]),
            "avg_power_w": r(d["avg_power_w"]),
            "peak_power_w": r(d["peak_power_w"]),
            "avg_voltage_v": r(d["avg_voltage_v"]),
            "avg_current_a": r(d["avg_current_a"]),
            "avg_power_factor": r(d["avg_power_factor"], 3),
            "energy_kwh": kwh,
            "cost": round(kwh * price, 2),
        })

    return {
        "period_start": start.isoformat(),
        "period_end": end.isoformat(),
        "device_id": device_id,
        "price_per_kwh": price,
        "total_energy_kwh": round(sum(d["energy_kwh"] for d in devices), 3),
        "total_cost": round(sum(d["cost"] for d in devices), 2),
        "total_samples": sum(d["sample_count"] for d in devices),
        "devices": devices,
        "generated_at": datetime.now(LOCAL_TZ).isoformat(),
    }


# -------------------------------------------------------------- endpoint
@router.get("/history")
def export_history(
    limit: int = Query(20, ge=1, le=100),
    user=Depends(get_current_user),
    conn=Depends(get_db),
):
    """Riwayat ekspor. Admin melihat semua, role lain hanya miliknya."""
    where, params = ("", ()) if user["role"] == "admin" else ("WHERE eh.performed_by = %s", (user["id"],))
    with conn.cursor() as cur:
        cur.execute(
            f"""
            SELECT eh.id, eh.format, eh.period_start, eh.period_end, eh.device_id,
                   eh.filename, eh.row_count, eh.status, eh.exported_at,
                   u.username AS performed_by
            FROM export_history eh
            LEFT JOIN users u ON u.id = eh.performed_by
            {where}
            ORDER BY eh.exported_at DESC
            LIMIT %s
            """,
            (*params, limit),
        )
        return cur.fetchall()


@router.get("/data")
def export_data(
    request: Request,
    format: Literal["csv", "json"] = Query("csv"),
    start_time: datetime = Query(...),
    end_time: datetime = Query(...),
    device_id: str | None = Query(None, min_length=2, max_length=50),
    user=Depends(get_current_user),
    conn=Depends(get_db),
):
    """Unduh data pembacaan mentah (energy_readings) sebagai CSV atau JSON."""
    start, end = _validate_range(start_time, end_time)
    rows = _fetch_readings(conn, start, end, device_id)
    filename = _filename(format, "semfs_data", device_id, start, end)

    records = [{**r, "time": _fmt_time(r["time"])} for r in rows]

    if format == "csv":
        buf = io.StringIO()
        writer = csv.DictWriter(buf, fieldnames=DATA_COLUMNS, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(records)
        content = ("\ufeff" + buf.getvalue()).encode("utf-8")  # BOM agar Excel membaca UTF-8
        media = "text/csv; charset=utf-8"
    else:
        content = json.dumps(records, ensure_ascii=False, indent=2).encode("utf-8")
        media = "application/json"

    _log_export(conn, user, format, start, end, device_id, filename, len(records), request)
    return Response(content, media_type=media,
                    headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@router.get("/report")
def report_summary(
    start_time: datetime = Query(...),
    end_time: datetime = Query(...),
    device_id: str | None = Query(None, min_length=2, max_length=50),
    user=Depends(get_current_user),
    conn=Depends(get_db),
):
    """Ringkasan laporan (untuk pratinjau di layar)."""
    start, end = _validate_range(start_time, end_time)
    return _build_summary(conn, start, end, device_id)


@router.get("/report.pdf")
def report_pdf(
    request: Request,
    start_time: datetime = Query(...),
    end_time: datetime = Query(...),
    device_id: str | None = Query(None, min_length=2, max_length=50),
    user=Depends(get_current_user),
    conn=Depends(get_db),
):
    """Laporan konsumsi energi dalam format PDF."""
    try:
        from reportlab.lib import colors
        from reportlab.lib.pagesizes import A4, landscape
        from reportlab.lib.styles import getSampleStyleSheet
        from reportlab.lib.units import cm
        from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
    except ImportError:
        raise HTTPException(status_code=500, detail="Library reportlab belum terpasang (pip install reportlab)")

    start, end = _validate_range(start_time, end_time)
    s = _build_summary(conn, start, end, device_id)
    filename = _filename("pdf", "semfs_laporan", device_id, start, end)

    styles = getSampleStyleSheet()
    out = io.BytesIO()
    doc = SimpleDocTemplate(out, pagesize=landscape(A4), leftMargin=1.5 * cm, rightMargin=1.5 * cm,
                            topMargin=1.5 * cm, bottomMargin=1.5 * cm, title="Laporan Energi SEMF")

    def rp(n):  # format Rupiah
        return "Rp " + f"{n:,.0f}".replace(",", ".")

    story = [
        Paragraph("Laporan Konsumsi Energi - SEMF", styles["Title"]),
        Paragraph(f"Periode: {_fmt_time(start)} s/d {_fmt_time(end)} (WIB)", styles["Normal"]),
        Paragraph(f"Device: {device_id or 'Semua device'} &nbsp;|&nbsp; "
                  f"Tarif: {rp(s['price_per_kwh'])}/kWh &nbsp;|&nbsp; "
                  f"Dibuat oleh: {user['username']}", styles["Normal"]),
        Spacer(1, 0.5 * cm),
        Paragraph(f"<b>Total energi:</b> {s['total_energy_kwh']:,.2f} kWh &nbsp;&nbsp; "
                  f"<b>Total biaya:</b> {rp(s['total_cost'])}", styles["Heading3"]),
        Spacer(1, 0.3 * cm),
    ]

    header = ["Device", "Lokasi", "Sampel", "Rata2 Daya (W)", "Puncak (W)",
              "Rata2 Tegangan (V)", "Rata2 Arus (A)", "PF", "Energi (kWh)", "Biaya"]
    data = [header]
    for d in s["devices"]:
        data.append([
            d["device_name"] or d["device_id"], d["location"] or "-", d["sample_count"],
            d["avg_power_w"], d["peak_power_w"], d["avg_voltage_v"], d["avg_current_a"],
            d["avg_power_factor"], f"{d['energy_kwh']:.3f}", rp(d["cost"]),
        ])
    if len(data) == 1:
        data.append(["Tidak ada data pada periode ini"] + [""] * 9)

    table = Table(data, repeatRows=1)
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#ea580c")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTSIZE", (0, 0), (-1, -1), 8),
        ("GRID", (0, 0), (-1, -1), 0.25, colors.grey),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f9fafb")]),
        ("ALIGN", (2, 1), (-1, -1), "RIGHT"),
    ]))
    story += [table, Spacer(1, 0.4 * cm),
              Paragraph(f"Dibuat pada {_fmt_time(datetime.now(LOCAL_TZ))} WIB", styles["Italic"])]
    doc.build(story)

    _log_export(conn, user, "pdf", start, end, device_id, filename, len(s["devices"]), request)
    return Response(out.getvalue(), media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{filename}"'})