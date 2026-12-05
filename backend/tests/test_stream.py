import asyncio
import json
from datetime import datetime, timezone

from starlette.websockets import WebSocketDisconnect

from app.routes import stream


class UnauthenticatedSocket:
    accepted = False
    close_code = None

    async def accept(self):
        self.accepted = True

    async def receive_json(self):
        return {"type": "invalid"}

    async def close(self, code, reason):
        self.close_code = code


def test_monitoring_stream_rejects_invalid_authentication():
    websocket = UnauthenticatedSocket()

    asyncio.run(stream.monitoring_stream(websocket))

    assert websocket.accepted
    assert websocket.close_code == 1008


class AuthenticatedSocket:
    def __init__(self):
        self.payload = None

    async def accept(self):
        pass

    async def receive_json(self):
        return {"type": "auth", "token": "valid"}

    async def send_json(self, payload):
        json.dumps(payload)
        self.payload = payload
        raise WebSocketDisconnect(code=1000)


def test_monitoring_stream_serializes_reading_timestamps(monkeypatch):
    moment = datetime(2026, 11, 7, tzinfo=timezone.utc)
    websocket = AuthenticatedSocket()
    monkeypatch.setattr(stream, "_validate_token", lambda _token: True)
    monkeypatch.setattr(stream, "_latest_readings", lambda _device_id: [{"time": moment}])

    asyncio.run(stream.monitoring_stream(websocket))

    assert websocket.payload["items"][0]["time"] == moment.isoformat()
