import psycopg2
from psycopg2.extras import RealDictCursor

from .config import DATABASE_URL


USER_COLUMNS = (
    "id, username, email, role, employment_status, department, created_at, "
    "(avatar IS NOT NULL) AS has_avatar, avatar_updated_at"
)


def get_db():
    conn = psycopg2.connect(DATABASE_URL, cursor_factory=RealDictCursor)
    try:
        yield conn
    finally:
        conn.close()
