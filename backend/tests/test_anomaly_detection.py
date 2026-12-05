from datetime import datetime, timedelta, timezone

import pytest

from app.anomaly_detection import detect_iqr_anomalies


def test_detects_spike_against_previous_window():
    start = datetime(2026, 1, 1, tzinfo=timezone.utc)
    samples = [(start + timedelta(minutes=i), 10.0) for i in range(8)]
    samples.append((start + timedelta(minutes=8), 100.0))

    result = detect_iqr_anomalies(samples, window=8)

    assert len(result) == 1
    assert result[0]["anomaly_type"] == "spike"
    assert result[0]["severity"] == "high"
    assert result[0]["value"] == 100


def test_requires_minimum_window():
    with pytest.raises(ValueError, match="minimal 8"):
        detect_iqr_anomalies([], window=7)


def test_stable_signal_tolerates_small_measurement_variations():
    start = datetime(2026, 1, 1, tzinfo=timezone.utc)
    samples = [(start + timedelta(minutes=i), value) for i, value in enumerate([10] * 8 + [10.3])]

    assert detect_iqr_anomalies(samples, window=8) == []
