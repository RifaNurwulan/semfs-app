"""..
main.py
-------
Titik masuk aplikasi FastAPI.

Jalankan dari folder backend/ (venv aktif):
    uvicorn app.main:app --reload

Dokumentasi interaktif otomatis:  http://127.0.0.1:8000/docs
"""

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from .config import CORS_ORIGINS
from .database import get_db
from .routes import auth, devices, maintenance, notifications, support, users, monitoring, settings, forecasting, export


api = FastAPI(title="SEMF API", version="0.1.0")

api.include_router(auth.router)
api.include_router(users.router)
api.include_router(notifications.router)
api.include_router(support.router)
api.include_router(devices.router)
api.include_router(monitoring.router)
api.include_router(settings.router)
api.include_router(maintenance.router)
api.include_router(forecasting.router)
api.include_router(export.router)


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

