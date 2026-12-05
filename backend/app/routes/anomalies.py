from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query

from ..anomaly_detection import detect_iqr_anomalies
from ..database import get_db
from ..deps import get_current_user, require_roles

router = APIRouter(prefix="/anomalies", tags=["Anomaly Detection"])
MAX_SAMPLES = 10_000
WINDOW_SIZE = 24
SAMPLE_INTERVAL_MINUTES = 15


def _validated_range(start_time: datetime | None, end_time: datetime | None):
    end = end_time or datetime.now(timezone.utc)
    start = start_time or end - timedelta(hours=24)
    if start.tzinfo is None:
        start = start.replace(tzinfo=timezone.utc)
    if end.tzinfo is None:
        end = end.replace(tzinfo=timezone.utc)
    if start >= end or end - start > timedelta(days=30):
        raise HTTPException(status_code=422, detail="Rentang waktu harus valid dan maksimal 30 hari")
    return start, end


def run_detection(cur, device_id: str | None, start: datetime, end: datetime):
    cur.execute(
        """
        SELECT device_id, time_bucket('15 minutes', time) AS time, AVG(daya) AS daya
        FROM energy_readings
        WHERE time >= %s AND time < %s
          AND daya IS NOT NULL
          AND (%s::text IS NULL OR device_id = %s)
        GROUP BY device_id, time_bucket('15 minutes', time)
        ORDER BY device_id, time
        LIMIT %s
        """,
        (
            start - timedelta(minutes=SAMPLE_INTERVAL_MINUTES * WINDOW_SIZE),
            end,
            device_id,
            device_id,
            MAX_SAMPLES + 1,
        ),
    )
    rows = cur.fetchall()
    if len(rows) > MAX_SAMPLES:
        raise HTTPException(status_code=413, detail="Terlalu banyak sampel; persempit rentang waktu")

    grouped = defaultdict(list)
    for row in rows:
        grouped[row["device_id"]].append((row["time"], float(row["daya"])))

    found = []
    for meter_id, samples in grouped.items():
        for anomaly in detect_iqr_anomalies(samples, WINDOW_SIZE):
            if anomaly["detected_at"] < start:
                continue
            description = (
                f"Daya {anomaly['value']:.2f} W berada di luar rentang "
                f"IQR {anomaly['lower_bound']:.2f}-{anomaly['upper_bound']:.2f} W"
            )
            cur.execute(
                """
                INSERT INTO anomaly_detections
                    (device_id, detected_at, anomaly_type, severity, description)
                SELECT %s, %s, %s, %s, %s
                WHERE NOT EXISTS (
                    SELECT 1 FROM anomaly_detections
                    WHERE device_id = %s AND detected_at = %s AND anomaly_type = %s
                )
                RETURNING id
                """,
                (
                    meter_id, anomaly["detected_at"], anomaly["anomaly_type"],
                    anomaly["severity"], description, meter_id,
                    anomaly["detected_at"], anomaly["anomaly_type"],
                ),
            )
            inserted = cur.fetchone()
            if inserted:
                found.append({
                    "id": inserted["id"],
                    "device_id": meter_id,
                    **anomaly,
                    "description": description,
                })
    return {"created": len(found), "items": found}


@router.post("/detect")
def detect_anomalies(
    device_id: str | None = Query(None, min_length=2, max_length=50),
    start_time: datetime | None = Query(None),
    end_time: datetime | None = Query(None),
    user=Depends(require_roles("admin", "operator")),
    conn=Depends(get_db),
):
    start, end = _validated_range(start_time, end_time)
    with conn.cursor() as cur:
        result = run_detection(cur, device_id, start, end)
    conn.commit()
    return result


@router.get("")
def list_anomalies(
    device_id: str | None = Query(None, min_length=2, max_length=50),
    start_time: datetime | None = Query(None),
    end_time: datetime | None = Query(None),
    limit: int = Query(200, ge=1, le=500),
    user=Depends(get_current_user),
    conn=Depends(get_db),
):
    start, end = _validated_range(start_time, end_time)
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT id, device_id, detected_at, anomaly_type, severity, description, is_notified
            FROM anomaly_detections
            WHERE detected_at >= %s AND detected_at < %s
              AND (%s::text IS NULL OR device_id = %s)
            ORDER BY detected_at DESC
            LIMIT %s
            """,
            (start, end, device_id, device_id, limit),
        )
        return cur.fetchall()
