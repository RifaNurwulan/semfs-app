from __future__ import annotations

import hashlib
import math
from datetime import datetime, timedelta, timezone


def sample_energy_series(
    device_id: str,
    count: int = 24 * 21,
    end_time: datetime | None = None,
) -> list[tuple[datetime, float]]:
    if count < 1:
        raise ValueError("Jumlah sampel harus lebih besar dari nol")
    end = end_time or datetime.now(timezone.utc)
    if end.tzinfo is None:
        end = end.replace(tzinfo=timezone.utc)
    end = end.astimezone(timezone.utc).replace(minute=0, second=0, microsecond=0)
    seed = int.from_bytes(hashlib.sha256(device_id.encode("utf-8")).digest()[:4], "big")
    daily_phase = (seed % 360) * math.pi / 180
    weekly_phase = ((seed >> 8) % 360) * math.pi / 180
    baseline = 8.0 + (seed % 500) / 100
    points = []
    for offset in range(count - 1, -1, -1):
        timestamp = end - timedelta(hours=offset)
        hour = timestamp.hour
        day = timestamp.timetuple().tm_yday
        daily = 2.4 * math.sin((hour - 7) * math.tau / 24 + daily_phase)
        weekly = 0.9 * math.sin(day * math.tau / 7 + weekly_phase)
        trend = (count - offset) * 0.004
        variation = 0.15 * math.sin((seed % 97 + count - offset) * 1.71)
        energy = max(0.2, baseline + daily + weekly + trend + variation)
        points.append((timestamp, round(energy, 4)))
    return points


def sample_metric_series(
    device_id: str,
    metric: str,
    count: int = 24 * 21,
    end_time: datetime | None = None,
) -> list[tuple[datetime, float]]:
    """Return clearly marked demo values for metrics without meter readings."""
    if metric not in {"temperatur", "efisiensi"}:
        raise ValueError("Parameter simulasi tidak didukung")
    if count < 1:
        raise ValueError("Jumlah sampel harus lebih besar dari nol")
    end = end_time or datetime.now(timezone.utc)
    if end.tzinfo is None:
        end = end.replace(tzinfo=timezone.utc)
    end = end.astimezone(timezone.utc).replace(minute=0, second=0, microsecond=0)
    points = []
    for offset in range(count - 1, -1, -1):
        timestamp = end - timedelta(hours=offset)
        points.append((timestamp, sample_metric_value(device_id, metric, timestamp)))
    return points


def sample_metric_value(device_id: str, metric: str, timestamp: datetime) -> float:
    if metric not in {"temperatur", "efisiensi"}:
        raise ValueError("Parameter simulasi tidak didukung")
    if timestamp.tzinfo is None:
        timestamp = timestamp.replace(tzinfo=timezone.utc)
    timestamp = timestamp.astimezone(timezone.utc)
    seed = int.from_bytes(hashlib.sha256(f"{device_id}:{metric}".encode("utf-8")).digest()[:4], "big")
    daily_phase = (seed % 360) * math.pi / 180
    weekly_phase = ((seed >> 8) % 360) * math.pi / 180
    baseline = 29 + seed % 60 / 10 if metric == "temperatur" else 88 + seed % 50 / 10
    hour = timestamp.hour + timestamp.minute / 60
    daily = math.sin((hour - 7) * math.tau / 24 + daily_phase)
    weekly = math.sin(timestamp.timetuple().tm_yday * math.tau / 7 + weekly_phase)
    elapsed_hours = int(timestamp.timestamp() // 3600)
    variation = 0.3 * math.sin((seed % 97 + elapsed_hours) * 1.71)
    if metric == "temperatur":
        value = min(55.0, max(18.0, baseline + 4.0 * daily + 1.2 * weekly + variation))
    else:
        value = min(99.5, max(65.0, baseline + 2.0 * daily + weekly + variation))
    return round(value, 3)
