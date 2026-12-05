# AGENTS.md

SEMF: Python 3.9+/FastAPI backend (`backend/app/`) and React 19 + TypeScript + Vite + Tailwind 4 frontend (`frontend/src/`); keep user-facing copy Indonesian.
PostgreSQL 17 + TimescaleDB; add DB changes as ordered SQL migrations in `backend/database/migrations/` (triggers/views in `backend/database/triggers/`), never rewrite applied ones, never commit `.env`/secrets, and avoid new dependencies.
Follow root `README.md` for env and migration order; backend DB checks need a configured `.env`. Frontend API URL defaults to `http://127.0.0.1:8000`; override with `VITE_API_URL`.

## Commands
- Backend setup: `cd backend; py -3 -m venv venv; .\venv\Scripts\Activate.ps1; pip install -r requirements-dev.txt`.
- Run API: `cd backend; uvicorn app.main:app --reload` (health: `/health`, docs: `/docs`).
- Backend tests: `cd backend; python -m pytest -q tests`; single test: `python -m pytest -q tests/test_anomaly_detection.py::test_detects_spike_against_previous_window`.
- Migrations: `psql -U postgres -d semfs_db -f backend/database/migrations/NNN_*.sql` in README order from repo root.
- Frontend: `cd frontend; npm install; npm run dev`; build `npm run build` (`tsc -b && vite build`); lint `npm run lint`. No frontend test script is configured.

## Conventions
- Keep routes, Pydantic schemas, security/deps, and DB access separated; API calls/response types in `frontend/src/lib/api.ts`, permissions in `lib/features.ts`, guards in `src/auth/`; keep token handling consistent and never bypass role checks.

## Style
- Python: PEP 8; `snake_case` modules/functions, `PascalCase` classes, `UPPER_CASE` constants, `_` helpers; type hints on models/helpers; stdlib → third-party → relative imports; parameterized SQL (`%s`); thin routes with Pydantic schemas.
- Python errors: `ValueError` for domain validation, `HTTPException(status_code=status.HTTP_...)` with Indonesian `detail`; catch specific DB errors and rollback; assert failures with `pytest.raises(..., match=...)`.
- TS/React: 2 spaces, single quotes, no semicolons, trailing commas; `interface` for shapes, `type` for unions, `import type` for type-only imports; `PascalCase` components/types, `camelCase` vars; `ApiError` plus `err instanceof Error ? ... : Indonesian fallback`; Tailwind utilities and shared `components/ui`.
