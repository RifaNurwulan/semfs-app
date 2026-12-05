import math
from collections.abc import Sequence
from datetime import datetime


def _quantile(sorted_values: Sequence[float], proportion: float) -> float:
    position = (len(sorted_values) - 1) * proportion
    lower = math.floor(position)
    upper = math.ceil(position)
    weight = position - lower
    return sorted_values[lower] * (1 - weight) + sorted_values[upper] * weight


def detect_iqr_anomalies(
    samples: Sequence[tuple[datetime, float]],
    window: int = 24,
) -> list[dict]:
    if window < 8:
        raise ValueError("Jendela deteksi minimal 8 sampel")
    results = []
    for index in range(window, len(samples)):
        timestamp, raw_value = samples[index]
        value = float(raw_value)
        history = sorted(float(sample[1]) for sample in samples[index - window:index])
        if not math.isfinite(value) or not all(math.isfinite(item) for item in history):
            continue
        q1, q3 = _quantile(history, 0.25), _quantile(history, 0.75)
        spread = max(q3 - q1, abs(_quantile(history, 0.5)) * 0.05, 0.1)
        lower, upper = q1 - 1.5 * spread, q3 + 1.5 * spread
        if value < lower or value > upper:
            severity = "high" if value < q1 - 3 * spread or value > q3 + 3 * spread else "medium"
            results.append({
                "detected_at": timestamp,
                "value": value,
                "lower_bound": lower,
                "upper_bound": upper,
                "anomaly_type": "drop" if value < lower else "spike",
                "severity": severity,
            })
    return results
