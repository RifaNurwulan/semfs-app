import asyncio
import logging
from datetime import datetime, timezone

import jwt
import psycopg2
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from fastapi.encoders import jsonable_encoder
from psycopg2.extras import RealDictCursor

from ..config import DATABASE_URL
from ..device_status import apply_effective_status
from ..security import decode_access_token

router = APIRouter(prefix="/monitoring", tags=["Monitoring"])
log = logging.getLogger(__name__)


def _validate_token(token: str) -> bool:
    payload = decode_access_token(token)
    user_id = int(payload["sub"])
    issued_at = int(payload.get("iat", 0))
    conn = psycopg2.connect(DATABASE_URL, cursor_factory=RealDictCursor)
    try:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT password_changed_at FROM users WHERE id = %s",
                (user_id,),
            )
            user = cur.fetchone()
            return bool(
                user is not None
                and (
                    user["password_changed_at"] is None
                    or issued_at >= int(user["password_changed_at"].timestamp())
                )
            )
    finally:
        conn.close()


def _latest_readings(device_id: str | None) -> list[dict]:
    conn = psycopg2.connect(DATABASE_URL, cursor_factory=RealDictCursor)
    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT pm.device_id, pm.device_name, pm.status, pm.enabled, pm.last_seen_at,
                       latest.time, latest.arus, latest.tegangan, latest.daya, latest.energy
                FROM power_meters AS pm
                LEFT JOIN LATERAL (
                    SELECT time, arus, tegangan, daya, energy
                    FROM energy_readings
                    WHERE device_id = pm.device_id
                    ORDER BY time DESC
                    LIMIT 1
                ) AS latest ON TRUE
                WHERE (%s::text IS NULL OR pm.device_id = %s)
                ORDER BY pm.device_id
                """,
                (device_id, device_id),
            )
            rows = cur.fetchall()
    finally:
        conn.close()
    now = datetime.now(timezone.utc)
    return [apply_effective_status(row, now) for row in rows]


@router.websocket("/stream")
async def monitoring_stream(websocket: WebSocket, device_id: str | None = None):
    await websocket.accept()
    try:
        auth_message = await asyncio.wait_for(websocket.receive_json(), timeout=10)
        if not isinstance(auth_message, dict) or auth_message.get("type") != "auth":
            await websocket.close(code=1008, reason="Autentikasi diperlukan")
            return
        token = auth_message.get("token")
        if not isinstance(token, str) or not token:
            await websocket.close(code=1008, reason="Autentikasi diperlukan")
            return
        authenticated = await asyncio.to_thread(_validate_token, token)
    except (jwt.InvalidTokenError, KeyError, ValueError, psycopg2.Error):
        authenticated = False
    except WebSocketDisconnect:
        return
    except asyncio.TimeoutError:
        await websocket.close(code=1008, reason="Autentikasi timeout")
        return
    if not authenticated:
        await websocket.close(code=1008, reason="Autentikasi tidak valid")
        return

    try:
        while True:
            readings = await asyncio.to_thread(_latest_readings, device_id)
            await websocket.send_json(jsonable_encoder({
                "type": "readings",
                "sent_at": datetime.now(timezone.utc),
                "items": readings,
            }))
            await asyncio.sleep(2)
    except WebSocketDisconnect:
        return
    except Exception:
        log.exception("Monitoring WebSocket failed")
        await websocket.close(code=1011, reason="Gagal memuat data monitoring")
