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
