from datetime import datetime, timedelta, timezone

from .config import DEVICE_STALE_SECONDS


def effective_status(
    status: str | None,
    last_seen_at: datetime | None,
    now: datetime | None = None,
) -> str | None:
    if status != "online":
        return status

    now = now or datetime.now(timezone.utc)
    if last_seen_at is None:
        return "offline"
    if last_seen_at.tzinfo is None:
        last_seen_at = last_seen_at.replace(tzinfo=timezone.utc)
    if now - last_seen_at > timedelta(seconds=DEVICE_STALE_SECONDS):
        return "offline"
    return status


def apply_effective_status(row: dict, now: datetime | None = None) -> dict:
    result = dict(row)
    result["status"] = effective_status(result.get("status"), result.get("last_seen_at"), now)
    return result
