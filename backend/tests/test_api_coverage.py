from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app import email_service
from app.config import CORS_ORIGINS
from app.main import api, app
from app.deps import get_current_user, require_roles
from app.database import get_db
from app.routes import exports, forecasting, anomalies, maintenance, notifications, support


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
        self.committed = False
        self.rolled_back = False

    def cursor(self):
        return self.cursor_instance

    def commit(self):
        self.committed = True

    def rollback(self):
        self.rolled_back = True


def _client(rows, role="admin"):
    conn = FakeConnection(rows)
    api.dependency_overrides[get_db] = lambda: conn
    api.dependency_overrides[get_current_user] = lambda: {"id": 1, "role": role, "username": "tester"}
    api.dependency_overrides[require_roles("admin", "operator")] = lambda: {"id": 1, "role": role, "username": "tester"}
    api.dependency_overrides[require_roles("admin")] = lambda: {"id": 1, "role": role, "username": "tester"}
    return TestClient(app), conn


def teardown_function(_):
    api.dependency_overrides.clear()


def test_unhandled_errors_keep_cors_headers():
    if not CORS_ORIGINS:
        pytest.skip("CORS_ORIGINS tidak mengizinkan origin untuk diuji")

    def fail_db():
        raise RuntimeError("database unavailable")

    api.dependency_overrides[get_db] = fail_db
    with TestClient(app, raise_server_exceptions=False) as client:
        response = client.get("/health", headers={"Origin": CORS_ORIGINS[0]})

    assert response.status_code == 500
    assert response.headers["access-control-allow-origin"] == CORS_ORIGINS[0]


def test_anomaly_list_returns_rows():
    now = datetime(2026, 1, 1, tzinfo=timezone.utc)
    client, _ = _client({
        (1, "all"): [{"id": 1, "device_id": "PM1", "detected_at": now, "anomaly_type": "spike", "severity": "warning", "description": "x", "is_notified": False}]
    })
    resp = client.get("/anomalies?start_time=2026-01-01T00:00:00Z&end_time=2026-01-02T00:00:00Z")
    assert resp.status_code == 200
    assert resp.json()[0]["device_id"] == "PM1"


def test_anomaly_detect_creates_rows(monkeypatch):
    client, conn = _client({})
    monkeypatch.setattr(anomalies, "run_detection", lambda cur, device_id, start, end: {"created": 2, "items": []})
    resp = client.post("/anomalies/detect?start_time=2026-01-01T00:00:00Z&end_time=2026-01-02T00:00:00Z")
    assert resp.status_code == 200
    assert resp.json()["created"] == 2
    assert conn.committed is True


def test_notifications_list_returns_items_and_unread_count():
    created_at = datetime(2026, 1, 1, tzinfo=timezone.utc)
    item = {
        "id": 9,
        "type": "anomaly",
        "severity": "warning",
        "title": "Anomali terdeteksi",
        "message": "Daya melebihi batas.",
        "device_id": "PM1",
        "created_at": created_at,
        "read": False,
    }
    client, conn = _client({
        (1, "all"): [item],
        (2, "one"): {"unread": 1},
    })
    api.dependency_overrides[get_current_user] = lambda: {
        "id": 1,
        "role": "admin",
        "username": "tester",
        "created_at": created_at,
    }

    response = client.get("/notifications?limit=20")

    assert response.status_code == 200
    assert response.json()["items"][0]["id"] == 9
    assert response.json()["unread_count"] == 1
    assert conn.cursor_instance.calls[0][1] == (1, created_at, 30, 20)
    assert conn.cursor_instance.calls[1][1] == (created_at, 30, 1)


def test_notifications_reject_limit_above_maximum():
    client, conn = _client({})

    response = client.get("/notifications?limit=101")

    assert response.status_code == 422
    assert conn.cursor_instance.calls == []


def test_notification_mark_read_is_user_scoped_and_committed():
    client, conn = _client({})

    response = client.post("/notifications/9/read")

    assert response.status_code == 200
    assert conn.cursor_instance.calls[0][1] == (9, 1)
    assert conn.committed is True


def test_notifications_mark_all_read_is_user_scoped_and_committed():
    created_at = datetime(2026, 1, 1, tzinfo=timezone.utc)
    client, conn = _client({})
    api.dependency_overrides[get_current_user] = lambda: {
        "id": 1,
        "role": "operator",
        "username": "tester",
        "created_at": created_at,
    }

    response = client.post("/notifications/read-all")

    assert response.status_code == 200
    assert conn.cursor_instance.calls[0][1] == (1, created_at, 30)
    assert conn.committed is True


def test_notifications_are_forbidden_for_viewers():
    client, conn = _client({})
    api.dependency_overrides[get_current_user] = lambda: {
        "id": 1,
        "role": "viewer",
        "username": "tester",
    }

    response = client.get("/notifications")

    assert response.status_code == 403
    assert conn.cursor_instance.calls == []


def test_maintenance_settings_update_persists_poll_interval():
    updated_at = datetime(2026, 1, 1, tzinfo=timezone.utc)
    client, conn = _client({
        (1, "one"): {
            "timezone": "Asia/Jakarta",
            "language": "id",
            "poll_interval_seconds": 30,
            "updated_at": updated_at,
        },
    })

    response = client.put(
        "/maintenance/settings",
        json={
            "timezone": "Asia/Jakarta",
            "language": "id",
            "poll_interval_seconds": 30,
        },
    )

    assert response.status_code == 200
    assert response.json()["poll_interval_seconds"] == 30
    query, params = conn.cursor_instance.calls[0]
    assert "poll_interval_seconds = %s" in query
    assert params == ("Asia/Jakarta", "id", 30)
    assert conn.committed is True


def test_forecast_training_status_idle():
    client, _ = _client({
        (1, "one"): None
    })
    resp = client.get("/forecasting/training/PM1?metric=energy")
    assert resp.status_code == 200
    assert resp.json()["status"] == "idle"


def test_forecast_training_request_queues(monkeypatch):
    client, _ = _client({
        (1, "one"): {"1": 1},
        (2, "all"): [{"value": 1.0}, {"value": 2.0}],
    })
    monkeypatch.setattr(forecasting, "train_device", lambda *args, **kwargs: None)
    resp = client.post("/forecasting/train", json={"device_id": "PM1", "horizon": 24, "metric": "energy"})
    assert resp.status_code == 202
    assert resp.json()["status"] == "queued"


def test_export_pdf_endpoint(monkeypatch):
    class PdfCursor:
        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

        def execute(self, *args, **kwargs):
            pass

        def fetchall(self):
            return [{"time": datetime(2026, 1, 1, tzinfo=timezone.utc), "device_id": "PM1", "energy": 1.0}]

    class PdfConn:
        def cursor(self):
            return PdfCursor()

        def close(self):
            pass

    client, _ = _client({})
    monkeypatch.setattr(exports.psycopg2, "connect", lambda *args, **kwargs: PdfConn())
    monkeypatch.setattr(exports, "_insert_export_log", lambda *args, **kwargs: None)
    resp = client.get("/exports/energy.pdf?start_time=2026-01-01T00:00:00Z&end_time=2026-01-02T00:00:00Z&metrics=energy")
    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("application/pdf")


def test_export_summary_returns_energy_cost_and_device_rows():
    client, _ = _client({
        (1, "one"): {"price_per_kwh": 2000},
        (2, "all"): [{
            "device_id": "PM1",
            "device_name": "Meter 1",
            "location": "Gedung A",
            "sample_count": 2,
            "avg_power_w": 500.0,
            "peak_power_w": 700.0,
            "avg_voltage_v": 220.0,
            "avg_current_a": 2.0,
            "avg_power_factor": 0.9,
            "first_energy": 10.0,
            "last_energy": 12.5,
        }, {
            "device_id": "PM2",
            "device_name": "Meter 2",
            "location": "Gedung B",
            "sample_count": 1,
            "avg_power_w": None,
            "peak_power_w": None,
            "avg_voltage_v": None,
            "avg_current_a": None,
            "avg_power_factor": None,
            "first_energy": 8.0,
            "last_energy": 7.0,
        }],
    })

    resp = client.get(
        "/exports/summary?start_time=2026-01-01T00:00:00Z&end_time=2026-01-02T00:00:00Z"
    )

    assert resp.status_code == 200
    body = resp.json()
    assert body["total_energy_kwh"] == 2.5
    assert body["total_cost"] == 5000
    assert body["total_samples"] == 3
    assert body["devices"][0]["device_id"] == "PM1"
    assert body["devices"][1]["energy_kwh"] == 0


def test_export_history_limits_non_admin_to_own_records():
    client, conn = _client({
        (1, "all"): [{
            "id": 3,
            "format": "csv",
            "filename": "laporan.csv",
            "row_count": 4,
            "status": "success",
        }],
    }, role="viewer")

    resp = client.get("/exports/history?limit=5&offset=20")

    assert resp.status_code == 200
    assert resp.json()[0]["filename"] == "laporan.csv"
    query, params = conn.cursor_instance.calls[0]
    assert "WHERE history.performed_by = %s" in query
    assert params == (1, 5, 20)


def test_support_resolve_sends_completion_email_to_reporter(monkeypatch):
    now = datetime(2026, 1, 1, tzinfo=timezone.utc)
    original = {
        "id": 7,
        "name": "Pelapor",
        "email": "reporter@example.com",
        "message": "Mohon bantuan untuk masalah perangkat.",
        "status": "new",
        "created_at": now,
        "resolved_at": None,
    }
    resolved = {**original, "status": "resolved", "resolved_at": now}
    client, conn = _client({(1, "one"): original, (2, "one"): resolved})
    sent = []
    monkeypatch.setattr(support, "send_support_resolved_email", lambda name, email: sent.append((name, email)))

    response = client.patch("/support/7", json={"status": "resolved"})

    assert response.status_code == 200
    assert response.json()["status"] == "resolved"
    assert conn.committed is True
    assert sent == [("Pelapor", "reporter@example.com")]


def test_resolved_support_request_cannot_be_reopened():
    now = datetime(2026, 1, 1, tzinfo=timezone.utc)
    resolved = {
        "id": 7,
        "name": "Pelapor",
        "email": "reporter@example.com",
        "message": "Mohon bantuan untuk masalah perangkat.",
        "status": "resolved",
        "created_at": now,
        "resolved_at": now,
    }
    client, conn = _client({(1, "one"): resolved})

    response = client.patch("/support/7", json={"status": "new"})

    assert response.status_code == 409
    assert response.json()["detail"] == "Pesan support yang sudah selesai tidak dapat dibuka kembali"
    assert conn.committed is False
    assert conn.rolled_back is True
    assert len(conn.cursor_instance.calls) == 1


def test_already_resolved_support_request_does_not_send_duplicate_email(monkeypatch):
    now = datetime(2026, 1, 1, tzinfo=timezone.utc)
    resolved = {
        "id": 7,
        "name": "Pelapor",
        "email": "reporter@example.com",
        "message": "Mohon bantuan untuk masalah perangkat.",
        "status": "resolved",
        "created_at": now,
        "resolved_at": now,
    }
    client, conn = _client({(1, "one"): resolved})
    sent = []
    monkeypatch.setattr(support, "send_support_resolved_email", lambda *args: sent.append(args))

    response = client.patch("/support/7", json={"status": "resolved"})

    assert response.status_code == 200
    assert response.json()["status"] == "resolved"
    assert sent == []
    assert conn.committed is False
    assert conn.rolled_back is True
    assert len(conn.cursor_instance.calls) == 1


def test_support_completion_email_is_addressed_to_reporter(monkeypatch):
    sent = []

    class FakeSMTP:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

        def starttls(self):
            pass

        def login(self, *_):
            pass

        def send_message(self, message):
            sent.append(message)

    monkeypatch.setattr(email_service, "SMTP_HOST", "smtp.example.com")
    monkeypatch.setattr(email_service, "SMTP_FROM", "no-reply@example.com")
    monkeypatch.setattr(email_service, "SMTP_USER", "")
    monkeypatch.setattr(email_service.smtplib, "SMTP", FakeSMTP)

    email_service.send_support_resolved_email("Pelapor", "reporter@example.com")

    assert len(sent) == 1
    assert sent[0]["To"] == "reporter@example.com"
    assert "ditandai selesai" in sent[0].get_content()


def test_simulation_efficiency_endpoint():
    client, _ = _client({
        (1, "all"): [{"device_id": "PM1", "device_name": "A", "energy_kwh": 10.0, "avg_power_w": 100.0}, {"device_id": "PM2", "device_name": "B", "energy_kwh": 5.0, "avg_power_w": 50.0}],
        (2, "one"): {"price_per_kwh": 1000},
    })
    resp = client.get("/simulation/efficiency?device_ids=PM2&start_time=2026-01-01T00:00:00Z&end_time=2026-01-02T00:00:00Z")
    assert resp.status_code == 200
    body = resp.json()
    assert body["saved_energy_kwh"] == 5.0
    assert body["simulated_energy_kwh"] == 10.0
