from datetime import datetime, timezone

from app import scheduled_tasks


class FakeCursor:
    def __init__(self, rows):
        self.rows = list(rows)
        self.executed = []
        self.executemany_calls = []

    def execute(self, query, params=()):
        self.executed.append((query, params))

    def executemany(self, query, params):
        self.executemany_calls.append((query, list(params)))

    def fetchone(self):
        return self.rows.pop(0) if self.rows else None

    def fetchall(self):
        row = self.rows.pop(0) if self.rows else []
        return row


def test_run_scheduled_anomalies_skips_when_recent(monkeypatch):
    now = datetime(2026, 1, 1, 12, 0, tzinfo=timezone.utc)
    cur = FakeCursor([{"detected_at": datetime(2026, 1, 1, 11, 50, tzinfo=timezone.utc)}])
    assert scheduled_tasks._run_scheduled_anomalies(cur, now) == 0


def test_run_scheduled_anomalies_runs_detection(monkeypatch):
    now = datetime(2026, 1, 1, 12, 0, tzinfo=timezone.utc)
    cur = FakeCursor([{"detected_at": datetime(2026, 1, 1, 10, 0, tzinfo=timezone.utc)}])
    monkeypatch.setattr(
        "app.routes.anomalies.run_detection",
        lambda cur, device_id, start, end: {"created": 3, "items": []},
    )
    assert scheduled_tasks._run_scheduled_anomalies(cur, now) == 3


def test_run_scheduled_forecasts_inserts_active_model(monkeypatch):
    now = datetime(2026, 1, 1, 12, 0, tzinfo=timezone.utc)
    cur = FakeCursor([
        [{"device_id": "PM1"}],
        None,
        [{"value": 1.0}, {"value": 2.0}],
    ])
    monkeypatch.setattr(scheduled_tasks, "_forecast_due", lambda cur, model_name, now: True)
    monkeypatch.setattr(scheduled_tasks, "_training_values", lambda cur, device_id, metric: [1.0, 2.0, 3.0])
    monkeypatch.setattr(
        scheduled_tasks,
        "make_forecast",
        lambda values, horizon: {
            "selected_model": "ar1",
            "predictions": [1.0] * horizon,
            "confidence": 0.8,
            "metrics": {"ar1": {"mae": 0.1, "rmse": 0.1, "mape": 1.0}},
            "model_state": {"name": "ar1", "parameters": {"intercept": 0, "slope": 1, "last_value": 1}},
        },
    )
    count = scheduled_tasks._run_scheduled_forecasts(cur, now)
    assert count == 8
    assert cur.executemany_calls
