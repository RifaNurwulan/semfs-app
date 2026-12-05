from datetime import datetime, timezone

from app.sample_data import sample_energy_series


def test_sample_series_is_reproducible_and_hourly():
    end_time = datetime(2026, 11, 7, 12, 45, tzinfo=timezone.utc)

    first = sample_energy_series("PM-001", count=48, end_time=end_time)
    second = sample_energy_series("PM-001", count=48, end_time=end_time)

    assert first == second
    assert len(first) == 48
    assert all(value > 0 for _, value in first)
    assert all((right[0] - left[0]).total_seconds() == 3600 for left, right in zip(first, first[1:]))
    assert first[-1][0].minute == 0


def test_sample_series_differs_between_devices():
    end_time = datetime(2026, 11, 7, tzinfo=timezone.utc)

    assert sample_energy_series("PM-001", 24, end_time) != sample_energy_series("PM-002", 24, end_time)
