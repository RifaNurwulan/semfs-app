import json
from datetime import datetime, timezone
from decimal import Decimal

from app.routes import exports


class FakeCursor:
    def __init__(self, rows):
        self.rows = rows
        self.query = None

    def execute(self, query, params):
        self.query = query
        self.params = params

    def fetchmany(self, _size):
        rows, self.rows = self.rows, []
        return rows

    def close(self):
        pass


class FakeConnection:
    def __init__(self, rows):
        self.fake_cursor = FakeCursor(rows)

    def cursor(self, **_kwargs):
        return self.fake_cursor

    def close(self):
        pass


def _mock_export(monkeypatch, rows):
    conn = FakeConnection(rows)
    monkeypatch.setattr(exports.psycopg2, "connect", lambda *_args, **_kwargs: conn)
    logged = []
    monkeypatch.setattr(exports, "_insert_export_log", lambda *args: logged.append(args))
    return conn, logged


def test_json_export_streams_valid_json_and_records_success(monkeypatch):
    moment = datetime(2026, 11, 7, tzinfo=timezone.utc)
    conn, logged = _mock_export(monkeypatch, [{
        "time": moment,
        "device_id": "PM-001",
        "energy": Decimal("12.50"),
    }])

    chunks = list(exports._stream_json(
        7, moment, moment.replace(hour=1), "PM-001",
        ("time", "device_id", "energy"),
    ))

    assert json.loads("".join(chunks)) == [{
        "time": moment.isoformat(),
        "device_id": "PM-001",
        "energy": 12.5,
    }]
    assert "SELECT time, device_id, energy" in conn.fake_cursor.query
    assert "{" not in conn.fake_cursor.query
    assert logged[0][1] == "json"
    assert logged[0][-2:] == (1, "success")


def test_csv_export_uses_selected_columns_and_logs_completion(monkeypatch):
    moment = datetime(2026, 11, 7, tzinfo=timezone.utc)
    conn, logged = _mock_export(monkeypatch, [{
        "time": moment,
        "device_id": "PM-001",
        "energy": Decimal("12.50"),
    }])

    chunks = list(exports._stream_csv(
        7, moment, moment.replace(hour=1), None,
        ("time", "device_id", "energy"),
        ("Time", "Device ID", "Energy"),
    ))

    assert chunks[0] == "Time,Device ID,Energy\r\n"
    assert "PM-001" in chunks[1]
    assert "SELECT time, device_id, energy" in conn.fake_cursor.query
    assert "{" not in conn.fake_cursor.query
    assert logged[0][1] == "csv"
    assert logged[0][-2:] == (1, "success")
