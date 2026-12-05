import hashlib
import logging
import threading
from datetime import datetime, timedelta, timezone

import psycopg2
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from psycopg2.extras import Json, RealDictCursor

from ..config import DATABASE_URL
from ..database import get_db
from ..deps import get_current_user, require_roles
from ..forecast_models import make_forecast
from ..sample_data import sample_energy_series
from ..schemas import ForecastTrainingRequest

router = APIRouter(prefix="/forecasting", tags=["Forecasting"])
log = logging.getLogger(__name__)
_training_lock = threading.Lock()
_training_state: dict[tuple[str, str], dict] = {}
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


def _training_values(cur, device_id: str, metric: str = "energy") -> tuple[list[float], bool]:
    if metric not in METRIC_COLUMNS:
        raise ValueError("Parameter forecasting tidak dikenal")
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
    values = [float(row["value"]) for row in reversed(cur.fetchall()) if row["value"] is not None]
    if values:
        return values, False
    if metric == "energy":
        return [value for _, value in sample_energy_series(device_id)], True
    return [], False


def _model_name(device_id: str, metric: str = "energy") -> str:
    if metric == "energy":
        return f"{device_id[:30]}-{hashlib.sha256(device_id.encode('utf-8')).hexdigest()[:10]}"
    suffix = hashlib.sha256(device_id.encode("utf-8")).hexdigest()[:8]
    return f"{device_id[:25]}-{suffix}-{metric}"


def train_device(device_id: str, user_id: int, horizon: int, metric: str = "energy") -> None:
    state_key = (device_id, metric)
    with _training_lock:
        _training_state[state_key] = {"status": "running", "error": None}
    conn = None
    try:
        conn = psycopg2.connect(DATABASE_URL, cursor_factory=RealDictCursor)
        with conn.cursor() as cur:
            values, is_sample_data = _training_values(cur, device_id, metric)
            if not values:
                raise ValueError(f"Tidak ada data aktual untuk parameter {metric}")
        result = make_forecast(values, horizon)
        now = datetime.now(timezone.utc)
        model_name = _model_name(device_id, metric)
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO forecast_models
                    (model_name, model_type, version, description, is_active, trained_at,
                     trained_by, hyperparams, metrics, updated_at)
                VALUES (%s, %s, '1', %s, TRUE, now(), %s, %s, %s, now())
                ON CONFLICT (model_name) DO UPDATE SET
                    model_type = EXCLUDED.model_type,
                    description = EXCLUDED.description,
                    is_active = TRUE,
                    trained_at = now(),
                    trained_by = EXCLUDED.trained_by,
                    hyperparams = EXCLUDED.hyperparams,
                    metrics = EXCLUDED.metrics,
                    updated_at = now()
                """,
                (
                    model_name,
                    "SeasonalNaive" if result["selected_model"] == "seasonal_naive" else "ARIMA" if result["selected_model"] in {"ar1", "arima"} else "Other",
                    f"Model {result['selected_model']} untuk {metric} device {device_id}",
                    user_id,
                    Json({
                        "device_id": device_id,
                        "metric": metric,
                        "horizon": horizon,
                        "data_source": "sample" if is_sample_data else "database",
                        "model_state": result["model_state"],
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
        conn.commit()
        with _training_lock:
            _training_state[state_key] = {
                "status": "completed",
                "error": None,
                "generated_at": now.isoformat(),
            }
    except Exception:
        if conn is not None:
            conn.rollback()
        log.exception("Forecast training failed for device %s", device_id)
        with _training_lock:
            _training_state[state_key] = {
                "status": "failed",
                "error": "Training gagal. Periksa log backend.",
            }
    finally:
        if conn is not None:
            conn.close()


@router.post("/train", status_code=status.HTTP_202_ACCEPTED)
def request_training(
    body: ForecastTrainingRequest,
    background_tasks: BackgroundTasks,
    user=Depends(require_roles("admin", "operator")),
    conn=Depends(get_db),
):
    with conn.cursor() as cur:
        cur.execute("SELECT 1 FROM power_meters WHERE device_id = %s", (body.device_id,))
        if cur.fetchone() is None:
            raise HTTPException(status_code=404, detail="Perangkat tidak ditemukan")
        values, _ = _training_values(cur, body.device_id, body.metric)
        if not values:
            raise HTTPException(
                status_code=422,
                detail=f"Belum ada data aktual untuk parameter {body.metric}",
            )
    with _training_lock:
        if _training_state.get((body.device_id, body.metric), {}).get("status") in {"queued", "running"}:
            raise HTTPException(status_code=409, detail="Training untuk perangkat ini sedang berjalan")
        _training_state[(body.device_id, body.metric)] = {"status": "queued", "error": None}
    background_tasks.add_task(train_device, body.device_id, user["id"], body.horizon, body.metric)
    return {
        "device_id": body.device_id,
        "status": "queued",
        "horizon": body.horizon,
        "metric": body.metric,
    }


@router.get("/training/{device_id}")
def training_status(
    device_id: str,
    metric: str = "energy",
    user=Depends(get_current_user),
    conn=Depends(get_db),
):
    if metric not in METRIC_COLUMNS:
        raise HTTPException(status_code=422, detail="Parameter forecasting tidak dikenal")
    with _training_lock:
        state = _training_state.get((device_id, metric))
    if state is not None:
        return {"device_id": device_id, **state}
    with conn.cursor() as cur:
        cur.execute(
            "SELECT trained_at FROM forecast_models WHERE model_name = %s AND is_active",
            (_model_name(device_id, metric),),
        )
        model = cur.fetchone()
    if model is None:
        return {"device_id": device_id, "status": "idle", "error": None}
    return {
        "device_id": device_id,
        "status": "completed",
        "error": None,
        "generated_at": model["trained_at"].isoformat() if model["trained_at"] else None,
    }


@router.get("")
def get_forecast(
    device_id: str = Query(..., min_length=2, max_length=50),
    horizon: int = Query(24, ge=1, le=720),
    metric: str = "energy",
    user=Depends(get_current_user),
    conn=Depends(get_db),
):
    if metric not in METRIC_COLUMNS:
        raise HTTPException(status_code=422, detail="Parameter forecasting tidak dikenal")
    with conn.cursor() as cur:
        model_name = _model_name(device_id, metric)
        model_tokens = [f"{metric}:ar1", f"{metric}:moving_average"]
        if metric == "energy":
            model_tokens.extend(("ar1", "moving_average"))
        cur.execute(
            """
            WITH latest AS (
                SELECT MAX(generated_at) AS generated_at
                FROM forecast_results
                WHERE device_id = %s AND model_used = ANY(%s)
            )
            SELECT forecast_results.forecast_time,
                   forecast_results.predicted_energy,
                   forecast_results.confidence,
                   forecast_results.model_used,
                   forecast_results.generated_at
            FROM forecast_results, latest
            WHERE device_id = %s AND forecast_results.generated_at = latest.generated_at
              AND forecast_results.model_used = ANY(%s)
            ORDER BY forecast_time
            LIMIT %s
            """,
            (device_id, model_tokens, device_id, model_tokens, horizon),
        )
        predictions = cur.fetchall()
        column = METRIC_COLUMNS[metric]
        if column is None:
            actual_query = """
                WITH readings AS (
                    SELECT time, energy,
                           LAG(energy) OVER (ORDER BY time) AS previous_energy
                    FROM energy_readings
                    WHERE device_id = %s
                      AND energy IS NOT NULL
                      AND time >= now() - INTERVAL '31 days'
                )
                SELECT time_bucket('1 hour', time) AS time,
                       SUM(GREATEST(energy - previous_energy, 0)) AS value
                FROM readings
                WHERE previous_energy IS NOT NULL
                  AND time >= now() - INTERVAL '30 days'
                GROUP BY time_bucket('1 hour', time)
                ORDER BY time
            """
        else:
            actual_query = f"""
                SELECT time_bucket('1 hour', time) AS time, AVG({column}) AS value
                FROM energy_readings
                WHERE device_id = %s
                  AND {column} IS NOT NULL
                  AND time >= now() - INTERVAL '30 days'
                GROUP BY time_bucket('1 hour', time)
                ORDER BY time
            """
        cur.execute(actual_query, (device_id,))
        actual = cur.fetchall()
        is_sample_data = False
        stored_model = predictions[0]["model_used"] if predictions else None
        model_used = stored_model.split(":")[-1] if stored_model else None
        metrics = None
        model_state = None
        training_data_source = None
        if model_used:
            cur.execute(
                """
                SELECT metrics, hyperparams FROM forecast_models
                WHERE model_name = %s
                """,
                (model_name,),
            )
            model = cur.fetchone()
            metrics = model["metrics"] if model else None
            hyperparams = (model["hyperparams"] or {}) if model else {}
            model_state = hyperparams.get("model_state")
            training_data_source = hyperparams.get("data_source")
        cur.execute("SELECT price_per_kwh FROM system_settings WHERE id = 1")
        tariff = cur.fetchone()
        if tariff is None:
            raise HTTPException(status_code=503, detail="Pengaturan tarif belum tersedia")
    return {
        "device_id": device_id,
        "model_used": model_used,
        "metrics": metrics,
        "model_state": model_state,
        "is_sample_data": is_sample_data,
        "training_data_source": training_data_source,
        "price_per_kwh": float(tariff["price_per_kwh"]),
        "actual": [{"time": row["time"], "value": row["value"]} for row in actual],
        "predictions": [
            {**row, "predicted_value": row["predicted_energy"], "model_used": row["model_used"].split(":")[-1]}
            for row in predictions
        ],
        "metric": metric,
    }
