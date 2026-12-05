import asyncio
import logging
from contextlib import asynccontextmanager, suppress

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from .config import CORS_ORIGINS
from .database import get_db
from .routes import (
    anomalies,
    auth,
    devices,
    export,
    exports,
    forecasting,
    maintenance,
    monitoring,
    notifications,
    settings,
    simulation,
    stream,
    support,
    users,
)

log = logging.getLogger(__name__)


async def _scheduler_loop(stop: asyncio.Event) -> None:
    from .scheduled_tasks import run_due_tasks

    while not stop.is_set():
        try:
            await asyncio.to_thread(run_due_tasks)
        except Exception:
            log.exception("Scheduled task loop gagal")
        try:
            await asyncio.wait_for(stop.wait(), timeout=60)
        except asyncio.TimeoutError:
            pass


@asynccontextmanager
async def lifespan(_app: FastAPI):
    stop = asyncio.Event()
    task = asyncio.create_task(_scheduler_loop(stop))
    try:
        yield
    finally:
        stop.set()
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task


api = FastAPI(title="SEMF API", version="0.1.0", lifespan=lifespan)

api.include_router(auth.router)
api.include_router(users.router)
api.include_router(notifications.router)
api.include_router(support.router)
api.include_router(devices.router)
api.include_router(monitoring.router)
api.include_router(export.router)
api.include_router(stream.router)
api.include_router(forecasting.router)
api.include_router(anomalies.router)
api.include_router(simulation.router)
api.include_router(settings.router)
api.include_router(exports.router)
api.include_router(maintenance.router)


@api.get("/health", tags=["System"])
def health(conn=Depends(get_db)):
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT 1")
        return {"status": "ok", "database": "connected"}
    except Exception:
        raise HTTPException(status_code=503, detail="Database tidak bisa diakses")


# Wrap the full ASGI app so CORS headers are also added to unhandled error responses.
app = CORSMiddleware(
    app=api,
    allow_origins=CORS_ORIGINS,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)
