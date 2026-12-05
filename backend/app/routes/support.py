import time

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request, status

from ..audit import record
from ..database import get_db
from ..deps import require_roles
from ..email_service import send_support_email, send_support_resolved_email
from ..schemas import MessageResponse, SupportRequestIn, SupportRequestOut, SupportStatusUpdate

router = APIRouter(prefix="/support", tags=["Support"])


MAX_PER_WINDOW = 5
WINDOW_SECONDS = 15 * 60
_hits: dict[str, list[float]] = {}


def _rate_limited(key: str) -> bool:
    now = time.time()
    recent = [t for t in _hits.get(key, []) if now - t < WINDOW_SECONDS]
    if len(recent) >= MAX_PER_WINDOW:
        _hits[key] = recent
        return True
    recent.append(now)
    _hits[key] = recent
    if len(_hits) > 10_000:
        for k in [k for k, v in _hits.items() if not v or now - v[-1] >= WINDOW_SECONDS]:
            del _hits[k]
    return False


@router.post("", response_model=MessageResponse, status_code=status.HTTP_201_CREATED)
def send_message(
    body: SupportRequestIn,
    request: Request,
    background: BackgroundTasks,
    conn=Depends(get_db),
):
    if _rate_limited(request.client.host if request.client else "unknown"):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Terlalu banyak pesan dalam waktu singkat. Coba lagi beberapa menit lagi.",
        )
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO support_requests (name, email, message) VALUES (%s, %s, %s)",
            (body.name.strip(), body.email.lower(), body.message.strip()),
        )
    conn.commit()
    background.add_task(send_support_email, body.name.strip(), body.email.lower(), body.message.strip())
    return {"message": "Pesan Anda sudah kami terima. Tim support akan membalas lewat email."}


@router.get("", response_model=list[SupportRequestOut])
def list_messages(
    limit: int = Query(50, ge=1, le=200),
    admin=Depends(require_roles("admin")),
    conn=Depends(get_db),
):
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT id, name, email, message, status, created_at, resolved_at
            FROM support_requests ORDER BY (status = 'new') DESC, created_at DESC, id DESC LIMIT %s
            """,
            (limit,),
        )
        return cur.fetchall()


@router.patch("/{request_id}", response_model=SupportRequestOut)
def update_status(
    request_id: int,
    body: SupportStatusUpdate,
    request: Request,
    background: BackgroundTasks,
    admin=Depends(require_roles("admin")),
    conn=Depends(get_db),
):
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT id, name, email, message, status, created_at, resolved_at
            FROM support_requests
            WHERE id = %s
            FOR UPDATE
            """,
            (request_id,),
        )
        row = cur.fetchone()
    if row is None:
        conn.rollback()
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pesan tidak ditemukan")
    if row["status"] == "resolved":
        conn.rollback()
        if body.status == "new":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Pesan support yang sudah selesai tidak dapat dibuka kembali",
            )
        return row
    if body.status == "new":
        conn.rollback()
        return row

    with conn.cursor() as cur:
        cur.execute(
            """
            UPDATE support_requests
            SET status = 'resolved', resolved_at = now()
            WHERE id = %s AND status = 'new'
            RETURNING id, name, email, message, status, created_at, resolved_at
            """,
            (request_id,),
        )
        row = cur.fetchone()
    if row is None:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Status pesan support sudah berubah",
        )
    record(
        conn,
        "support_status",
        user=admin,
        entity="support",
        entity_id=request_id,
        detail=body.status,
        request=request,
    )
    conn.commit()
    background.add_task(send_support_resolved_email, row["name"], row["email"])
    return row
