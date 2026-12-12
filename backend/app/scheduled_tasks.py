import logging
from datetime import datetime, timedelta, timezone

import psycopg2
from psycopg2.extras import Json, RealDictCursor

from .config import DATABASE_URL
from .forecast_models import make_forecast

log = logging.getLogger(__name__)
FORECAST_INTERVAL = timedelta(hours=6)
ANOMALY_INTERVAL = timedelta(minutes=15)
METRIC_COLUMNS = {
    "energy": None,
    "tegangan": "tegangan",
    "arus": "arus",
    "daya": "daya",
    "frekuensi": "frekuensi",
    "power_factor": "power_factor",
    "temperatur": "temperatur",
    "efisiensi": "efisiensi",
}
SIMULATED_COLUMNS = {
    "temperatur": "temperatur_is_simulated",
    "efisiensi": "efisiensi_is_simulated",
}


def _model_name(device_id: str, metric: str) -> str:
    import hashlib

    if metric == "energy":
        return f"{device_id[:30]}-{hashlib.sha256(device_id.encode('utf-8')).hexdigest()[:10]}"
    suffix = hashlib.sha256(device_id.encode("utf-8")).hexdigest()[:8]
    return f"{device_id[:25]}-{suffix}-{metric}"


def _training_values(cur, device_id: str, metric: str) -> list[float]:
    column = METRIC_COLUMNS[metric]
    if column is None:
        query = """
            WITH readings AS (
                SELECT time, energy,
                       LAG(energy) OVER (ORDER BY time) AS previous_energy
                FROM energy_readings
                WHERE device_id = %s
                  AND energy IS NOT NULL
                  AND time >= now() - INTERVAL '30 days'
            )
            SELECT SUM(GREATEST(energy - previous_energy, 0)) AS value
            FROM readings
            WHERE previous_energy IS NOT NULL
            GROUP BY time_bucket('1 hour', time)
            ORDER BY time_bucket('1 hour', time) DESC
            LIMIT 720
        """
    else:
        query = f"""
            SELECT AVG({column}) AS value
            FROM energy_readings
            WHERE device_id = %s
              AND {column} IS NOT NULL
              AND time >= now() - INTERVAL '30 days'
            GROUP BY time_bucket('1 hour', time)
            ORDER BY time_bucket('1 hour', time) DESC
            LIMIT 720
        """
    cur.execute(query, (device_id,))
    return [float(row["value"]) for row in reversed(cur.fetchall()) if row["value"] is not None]


def _has_simulated_values(cur, device_id: str, metric: str) -> bool:
    simulated_column = SIMULATED_COLUMNS.get(metric)
    if simulated_column is None:
        return False
    cur.execute(
        f"""SELECT BOOL_OR({simulated_column}) AS has_simulated
            FROM energy_readings
            WHERE device_id = %s
              AND {METRIC_COLUMNS[metric]} IS NOT NULL
              AND time >= now() - INTERVAL '30 days'""",
        (device_id,),
    )
    row = cur.fetchone()
    return bool(row and hasattr(row, "get") and row.get("has_simulated"))


def _forecast_due(cur, model_name: str, now: datetime) -> bool:
    cur.execute(
        "SELECT trained_at, hyperparams FROM forecast_models WHERE model_name = %s AND is_active",
        (model_name,),
    )
    row = cur.fetchone()
    if row is None:
        return False
    data_source = (row["hyperparams"] or {}).get("data_source")
    if data_source == "sample":
        return False
    trained_at = row["trained_at"]
    if trained_at is None:
        return True
    if trained_at.tzinfo is None:
        trained_at = trained_at.replace(tzinfo=timezone.utc)
    return now - trained_at >= FORECAST_INTERVAL


def _run_scheduled_forecasts(cur, now: datetime) -> int:
    cur.execute("SELECT device_id FROM power_meters WHERE enabled = TRUE ORDER BY device_id")
    devices = [row["device_id"] for row in cur.fetchall()]
    count = 0
    for device_id in devices:
        for metric in METRIC_COLUMNS:
            model_name = _model_name(device_id, metric)
            if not _forecast_due(cur, model_name, now):
                continue
            values = _training_values(cur, device_id, metric)
            if not values:
                continue
            result = make_forecast(values, 24)
            data_source = "sample" if _has_simulated_values(cur, device_id, metric) else "database"
            cur.execute(
                """
                INSERT INTO forecast_models
                    (model_name, model_type, version, description, is_active, trained_at,
                     trained_by, hyperparams, metrics, updated_at)
                VALUES (%s, %s, '1', %s, TRUE, now(), NULL, %s, %s, now())
                ON CONFLICT (model_name) DO UPDATE SET
                    model_type = EXCLUDED.model_type,
                    description = EXCLUDED.description,
                    is_active = TRUE,
                    trained_at = now(),
                    hyperparams = EXCLUDED.hyperparams,
                    metrics = EXCLUDED.metrics,
                    updated_at = now()
                """,
                (
                    model_name,
                    "ARIMA" if result["selected_model"] in {"ar1", "arima"} else "Other",
                    f"Model {result['selected_model']} untuk {metric} device {device_id}",
                    Json({
                        "device_id": device_id,
                        "metric": metric,
                        "horizon": 24,
                        "data_source": data_source,
                        "model_state": result["model_state"],
                        "scheduled": True,
                    }),
                    Json(result["metrics"]),
                ),
            )
            cur.executemany(
                """
                INSERT INTO forecast_results
                    (device_id, forecast_time, predicted_energy, confidence, model_used, generated_at)
                VALUES (%s, %s, %s, %s, %s, %s)
                """,
                [
                    (
                        device_id,
                        now + timedelta(hours=offset),
                        prediction,
                        result["confidence"],
                        f"{metric}:{result['selected_model']}",
                        now,
                    )
                    for offset, prediction in enumerate(result["predictions"], start=1)
                ],
            )
            count += 1
    return count


def _run_scheduled_anomalies(cur, now: datetime) -> int:
    cur.execute(
        """
        SELECT detected_at FROM anomaly_detections
        WHERE anomaly_type IN ('spike', 'drop')
        ORDER BY detected_at DESC LIMIT 1
        """
    )
    row = cur.fetchone()
    if row and row["detected_at"] and now - row["detected_at"].replace(tzinfo=timezone.utc) < ANOMALY_INTERVAL:
        return 0

    from .routes.anomalies import run_detection

    result = run_detection(cur, None, now - timedelta(hours=2), now)
    return int(result["created"])


def run_due_tasks() -> None:
    now = datetime.now(timezone.utc)
    conn = psycopg2.connect(DATABASE_URL, cursor_factory=RealDictCursor)
    try:
        with conn.cursor() as cur:
            forecast_count = _run_scheduled_forecasts(cur, now)
            anomaly_count = _run_scheduled_anomalies(cur, now)
        conn.commit()
        if forecast_count or anomaly_count:
            log.info("Scheduled tasks: %s forecast, %s anomaly", forecast_count, anomaly_count)
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
