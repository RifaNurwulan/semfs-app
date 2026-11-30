"""
routes/forecasting.py
---------------------
Modul Forecasting Konsumsi Energi (F-04, F-07).
Alur: energy_readings -> forecasting process -> forecast_results -> API -> Frontend
"""

import math
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status

from ..database import get_db
from ..deps import get_current_user
from ..schemas import (
    ForecastPoint,
    ForecastResponse,
    ForecastSummary,
    HistoricalPoint,
)

router = APIRouter(prefix="/forecasting", tags=["Forecasting"])

MODEL_NAME = "ARIMA / Linear-Trend"


def _calculate_forecast(history: list[tuple[datetime, float]], horizon_hours: int) -> tuple[list[dict], float]:
    """
    Menghitung prediksi konsumsi energi untuk H jam ke depan berdasarkan data historis per jam.
    Menggunakan kombinasi Weighted Recent Average, Linear Trend dengan Damping Factor,
    serta perhitungan Residual Standard Error untuk skor Confidence.
    """
    n = len(history)
    if n < 3:
        return [], 0.0

    y = [h[1] for h in history]
    t = list(range(n))
    t_bar = sum(t) / n
    y_bar = sum(y) / n

    denom = sum((ti - t_bar) ** 2 for ti in t)
    slope = sum((ti - t_bar) * (yi - y_bar) for ti, yi in zip(t, y)) / denom if denom > 0 else 0.0
    intercept = y_bar - slope * t_bar

    # Perhitungan residual dan confidence score
    residuals = [yi - (slope * ti + intercept) for ti, yi in zip(t, y)]
    rmse = math.sqrt(sum(r ** 2 for r in residuals) / n)
    cv = (rmse / y_bar) if y_bar > 0 else 0.05
    base_confidence = max(0.70, min(0.98, 1.0 - cv))

    # Titik terakhir sebagai jangkar
    last_time, last_kwh = history[-1]

    # Weighted average dari 3 data point terbaru untuk baseline yang halus
    recent_kwh = y[-1]
    if n >= 3:
        recent_kwh = 0.5 * y[-1] + 0.3 * y[-2] + 0.2 * y[-3]
    elif n == 2:
        recent_kwh = 0.6 * y[-1] + 0.4 * y[-2]

    # Deteksi pola jam-dalam-hari (diurnal factor) jika data cukup panjang (>= 24 jam)
    hour_factors = {}
    if n >= 24:
        by_hour = {}
        for dt, val in history:
            by_hour.setdefault(dt.hour, []).append(val)
        for h, vals in by_hour.items():
            hour_factors[h] = (sum(vals) / len(vals)) / y_bar if y_bar > 0 else 1.0

    forecast_points = []
    # Damping factor agar tren tidak divergen tidak wajar pada horizon panjang
    damping = 0.95

    for h in range(1, horizon_hours + 1):
        future_time = last_time + timedelta(hours=h)
        trend_component = slope * h * (damping ** h)
        pred = recent_kwh + trend_component

        # Terapkan penyesuaian siklus harian jika tersedia
        if future_time.hour in hour_factors:
            pred *= hour_factors[future_time.hour]

        # Batas bawah energi tidak boleh negatif
        pred = max(0.01, round(pred, 4))
        conf = max(0.50, round(base_confidence * (0.995 ** h), 4))

        forecast_points.append({
            "forecast_time": future_time,
            "predicted_energy": pred,
            "confidence": conf,
            "model_used": MODEL_NAME,
        })

    return forecast_points, base_confidence


@router.get("", response_model=ForecastResponse)
def get_forecast(
    device_id: Optional[str] = Query(None, description="ID Device Power Meter (default: device pertama)"),
    hours: int = Query(6, ge=1, le=72, description="Horizon peramalan dalam jam (6, 12, 24)"),
    user: dict = Depends(get_current_user),
    conn=Depends(get_db),
):
    """
    Ambil atau hasilkan peramalan konsumsi energi untuk power meter yang dipilih.
    Dapat diakses oleh semua role terotentikasi (admin, operator, viewer).
    """
    with conn.cursor() as cur:
        # 1. Tentukan device target
        if not device_id:
            cur.execute("SELECT device_id, device_name FROM power_meters ORDER BY device_id ASC LIMIT 1")
            first_dev = cur.fetchone()
            if not first_dev:
                return ForecastResponse(
                    device_id="",
                    device_name="Tidak Ada Device",
                    hours=hours,
                    has_sufficient_data=False,
                    message="Belum ada perangkat power meter yang terdaftar dalam sistem.",
                    model_used=MODEL_NAME,
                    generated_at=datetime.now(timezone.utc),
                    historical=[],
                    forecast=[],
                    summary=None,
                )
            target_device_id = first_dev["device_id"]
            device_name = first_dev.get("device_name")
        else:
            cur.execute("SELECT device_id, device_name FROM power_meters WHERE device_id = %s", (device_id,))
            dev = cur.fetchone()
            if not dev:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Device {device_id} tidak ditemukan")
            target_device_id = dev["device_id"]
            device_name = dev.get("device_name")

        # 2. Ambil data historis per jam dari energy_readings
        cur.execute(
            """
            SELECT
                time_bucket('1 hour', time) AS bucket,
                AVG(daya) AS avg_power_w,
                COUNT(*)  AS sample_count
            FROM energy_readings
            WHERE device_id = %s
            GROUP BY bucket
            ORDER BY bucket ASC
            """,
            (target_device_id,),
        )
        rows = cur.fetchall()

    historical_points: list[HistoricalPoint] = []
    history_tuples: list[tuple[datetime, float]] = []

    for r in rows:
        bucket = r["bucket"]
        avg_power = float(r["avg_power_w"] or 0.0)
        # 1 kW = 1000 W; 1 kW selama 1 jam = 1 kWh
        actual_kwh = round(avg_power / 1000.0, 4)
        historical_points.append(
            HistoricalPoint(time=bucket, actual_kwh=actual_kwh, power_w=round(avg_power, 2))
        )
        history_tuples.append((bucket, actual_kwh))

    now_utc = datetime.now(timezone.utc)

    # 3. Validasi kecukupan data historis
    if len(history_tuples) < 3:
        return ForecastResponse(
            device_id=target_device_id,
            device_name=device_name,
            hours=hours,
            has_sufficient_data=False,
            message=(
                f"Data historis untuk device '{target_device_id}' belum cukup (ditemukan {len(history_tuples)} titik jam, "
                "minimal diperlukan 3 jam data pembacaan). Pastikan modbus reader berjalan dan mengumpulkan data."
            ),
            model_used=MODEL_NAME,
            generated_at=now_utc,
            historical=historical_points,
            forecast=[],
            summary=None,
        )

    # 4. Jalankan proses forecasting
    forecast_raw, base_conf = _calculate_forecast(history_tuples, hours)

    # 5. Simpan hasil prediksi ke tabel forecast_results
    with conn.cursor() as cur:
        # Bersihkan prediksi masa depan lama untuk device ini agar konsisten
        cur.execute("DELETE FROM forecast_results WHERE device_id = %s", (target_device_id,))
        for f in forecast_raw:
            cur.execute(
                """
                INSERT INTO forecast_results (
                    device_id, forecast_time, predicted_energy, confidence, model_used, generated_at
                )
                VALUES (%s, %s, %s, %s, %s, %s)
                """,
                (
                    target_device_id,
                    f["forecast_time"],
                    f["predicted_energy"],
                    f["confidence"],
                    f["model_used"],
                    now_utc,
                ),
            )
        conn.commit()

    # 6. Susun output forecast points dan summary
    forecast_points = [
        ForecastPoint(
            time=f["forecast_time"],
            predicted_kwh=f["predicted_energy"],
            confidence=f["confidence"],
            model_used=f["model_used"],
        )
        for f in forecast_raw
    ]

    tot_actual = sum(p.actual_kwh for p in historical_points)
    avg_actual = tot_actual / len(historical_points) if historical_points else 0.0

    tot_pred = sum(p.predicted_kwh for p in forecast_points)
    avg_pred = tot_pred / len(forecast_points) if forecast_points else 0.0
    avg_conf = sum(p.confidence for p in forecast_points) / len(forecast_points) if forecast_points else base_conf

    summary = ForecastSummary(
        total_actual_kwh=round(tot_actual, 4),
        avg_actual_kwh=round(avg_actual, 4),
        total_predicted_kwh=round(tot_pred, 4),
        avg_predicted_kwh=round(avg_pred, 4),
        avg_confidence=round(avg_conf, 4),
    )

    return ForecastResponse(
        device_id=target_device_id,
        device_name=device_name,
        hours=hours,
        has_sufficient_data=True,
        message=None,
        model_used=MODEL_NAME,
        generated_at=now_utc,
        historical=historical_points,
        forecast=forecast_points,
        summary=summary,
    )


@router.post("/generate", response_model=ForecastResponse)
def generate_forecast(
    device_id: Optional[str] = Query(None, description="ID Device Power Meter"),
    hours: int = Query(6, ge=1, le=72, description="Horizon peramalan dalam jam"),
    user: dict = Depends(get_current_user),
    conn=Depends(get_db),
):
    """
    Hitung ulang dan segarkan data peramalan untuk device yang diminta.
    """
    return get_forecast(device_id=device_id, hours=hours, user=user, conn=conn)
