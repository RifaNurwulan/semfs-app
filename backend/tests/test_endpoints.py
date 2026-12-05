from datetime import datetime, timedelta, timezone

from app.routes.forecasting import _training_values, get_forecast, training_status
from app.routes.anomalies import _validated_range as _validated_anomaly_range, detect_anomalies
from app.routes.exports import _selected_columns, _validated_range
from app.routes.monitoring import monitoring_summary
from app.routes.settings import get_settings
from fastapi import HTTPException
import pytest


class FakeCursor:
    def __init__(self, rows):
        self.rows = rows
        self.calls = []
        self.index = 0

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def execute(self, query, params=()):
        self.calls.append((query, params))
        self.index += 1

    def fetchone(self):
        return self.rows.get((self.index, "one"))

    def fetchall(self):
        return self.rows.get((self.index, "all"), [])


class FakeConnection:
    def __init__(self, rows):
        self.cursor_instance = FakeCursor(rows)

    def cursor(self):
        return self.cursor_instance

    def commit(self):
        pass


def test_monitoring_query_uses_time_bucket_and_bound_device_filter():
    conn = FakeConnection({
        (1, "one"): {"price_per_kwh": 1500},
        (2, "all"): [],
        (3, "all"): [],
        (4, "one"): {"total_energy_kwh": 0},
        (5, "all"): [],
        (6, "all"): [],
        (7, "all"): [],
        (8, "all"): [],
    })

    result = monitoring_summary(
        period="1h",
        device_id="PM-001",
        start_time=None,
        end_time=None,
        metric_key="daya",
        user={"role": "viewer"},
        conn=conn,
    )

    query, params = conn.cursor_instance.calls[1]
    assert "time_bucket" in query
    assert params[-3:] == ("PM-001", "PM-001", "5 minutes")
    assert result["points"] == []


def test_forecasting_endpoint_returns_actuals_and_latest_forecast():
    forecast_time = datetime(2026, 11, 7, tzinfo=timezone.utc)
    conn = FakeConnection({
        (1, "all"): [{
            "forecast_time": forecast_time,
            "predicted_energy": 12.5,
            "confidence": 0.95,
            "model_used": "linear_trend",
            "generated_at": forecast_time,
        }],
        (2, "all"): [{"time": forecast_time, "value": 12.0}],
        (3, "one"): {"metrics": {
            "ar1": {"mae": 0.5, "rmse": 0.5, "mape": 4.0},
            "moving_average": {"mae": 1.0, "rmse": 1.1, "mape": 8.0},
        }, "hyperparams": {"model_state": {"name": "ar1", "parameters": {}}}},
        (4, "one"): {"price_per_kwh": 1500},
    })

    result = get_forecast(
        device_id="PM-001",
        horizon=1,
        user={"role": "viewer"},
        conn=conn,
    )

    assert "forecast_results.generated_at" in conn.cursor_instance.calls[0][0]
    assert "metrics, hyperparams" in conn.cursor_instance.calls[2][0]
    assert result["device_id"] == "PM-001"
    assert result["predictions"][0]["predicted_energy"] == 12.5
    assert result["actual"][0]["value"] > 0
    assert result["metrics"]["ar1"]["mae"] == 0.5
    assert result["model_state"]["name"] == "ar1"
    assert result["price_per_kwh"] == 1500
    assert result["is_sample_data"] is False
    assert len(result["actual"]) == 1


def test_training_uses_deterministic_sample_when_history_is_insufficient():
    cursor = FakeCursor({(1, "all"): []})

    values, is_sample_data = _training_values(cursor, "PM-001")

    assert len(values) == 24 * 21
    assert is_sample_data is True
    assert all(value > 0 for value in values)


def test_training_uses_all_available_real_data_instead_of_sample():
    cursor = FakeCursor({(1, "all"): [{"value": 3.5}, {"value": 2.5}, {"value": 1.5}]})

    values, is_sample_data = _training_values(cursor, "PM-001")

    assert values == [1.5, 2.5, 3.5]
    assert is_sample_data is False


def test_training_uses_selected_real_meter_metric():
    cursor = FakeCursor({(1, "all"): [{"value": 230.0}, {"value": 231.5}]})

    values, is_sample_data = _training_values(cursor, "PM-001", "tegangan")

    assert values == [231.5, 230.0]
    assert is_sample_data is False
    assert "AVG(tegangan)" in cursor.calls[0][0]


def test_training_status_can_be_restored_from_persisted_model():
    trained_at = datetime(2026, 11, 7, tzinfo=timezone.utc)
    conn = FakeConnection({(1, "one"): {"trained_at": trained_at}})

    result = training_status(
        device_id="PM-001",
        user={"role": "viewer"},
        conn=conn,
    )

    assert result["status"] == "completed"
    assert result["generated_at"] == trained_at.isoformat()


def test_anomaly_query_aggregates_to_15_minute_buckets_and_uses_device_range():
    start = datetime(2026, 11, 6, tzinfo=timezone.utc)
    end = datetime(2026, 11, 7, tzinfo=timezone.utc)
    conn = FakeConnection({(1, "all"): []})

    result = detect_anomalies(
        device_id="PM-001",
        start_time=start,
        end_time=end,
        user={"role": "operator"},
        conn=conn,
    )

    query, params = conn.cursor_instance.calls[0]
    assert "time_bucket('15 minutes', time)" in query
    assert params == (
        start - timedelta(hours=6),
        end,
        "PM-001",
        "PM-001",
        10_001,
    )
    assert result == {"created": 0, "items": []}


def test_anomaly_endpoint_persists_spike_for_selected_device_and_range():
    start = datetime(2026, 11, 6, tzinfo=timezone.utc)
    samples = [
        {"device_id": "PM-001", "time": start + timedelta(minutes=15 * index), "daya": 10}
        for index in range(24)
    ]
    samples.append({
        "device_id": "PM-001",
        "time": start + timedelta(hours=6),
        "daya": 100,
    })
    conn = FakeConnection({
        (1, "all"): samples,
        (2, "one"): {"id": 12},
    })

    result = detect_anomalies(
        device_id="PM-001",
        start_time=start,
        end_time=start + timedelta(hours=24),
        user={"role": "operator"},
        conn=conn,
    )

    assert result["created"] == 1
    assert result["items"][0]["id"] == 12
    assert result["items"][0]["anomaly_type"] == "spike"
    assert conn.cursor_instance.calls[1][1][0:2] == ("PM-001", start + timedelta(hours=6))


def test_anomaly_range_is_limited_to_30_days():
    start = datetime(2026, 10, 1, tzinfo=timezone.utc)
    end = datetime(2026, 11, 1, tzinfo=timezone.utc)

    with pytest.raises(HTTPException) as error:
        _validated_anomaly_range(start, end)

    assert error.value.status_code == 422


def test_settings_endpoint_returns_environment_polling_fallback(monkeypatch):
    from app.routes import settings

    monkeypatch.setattr(settings, "read_interval_from_environment", lambda: 12)
    conn = FakeConnection({
        (1, "one"): {
            "timezone": "Asia/Jakarta",
            "language": "id",
            "poll_interval_seconds": 12,
            "updated_at": datetime(2026, 11, 7, tzinfo=timezone.utc),
        },
    })

    result = get_settings(user={"role": "viewer"}, conn=conn)

    query, params = conn.cursor_instance.calls[0]
    assert "COALESCE(poll_interval_seconds, %s)" in query
    assert params == (12,)
    assert result["poll_interval_seconds"] == 12


def test_export_columns_are_whitelisted_and_range_is_limited():
    columns, headers = _selected_columns(["energy", "power_factor"])
    assert columns == ("time", "device_id", "energy", "power_factor")
    assert headers[-2:] == ("Konsumsi Energi (kWh)", "Power Factor")
    with pytest.raises(HTTPException) as error:
        _selected_columns(["energy; DROP TABLE users"])
    assert error.value.status_code == 422
    with pytest.raises(HTTPException) as error:
        _validated_range(datetime(2024, 1, 1), datetime(2026, 1, 2))
    assert error.value.status_code == 422
