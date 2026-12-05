# Project Instructions

## Project overview
- SEMF (Smart Energy Monitoring & Forecasting) is a full-stack Indonesian-language energy-monitoring application.
- Backend: Python 3.9+, FastAPI, psycopg2, Pydantic 2, PostgreSQL 17 with TimescaleDB.
- Frontend: React 19, TypeScript, Vite 8, Tailwind CSS 4, React Router 7.
- Run backend and frontend from separate terminals. The frontend defaults to `http://127.0.0.1:8000`; set `VITE_API_URL` in `frontend/.env` or before starting Vite when the API uses another port.

## Setup and validation commands

From the repository root on Windows:

```powershell
# Backend virtual environment
cd backend
py -3 -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
pip install -r requirements-dev.txt

# Run the API
uvicorn app.main:app --reload

# Health check and interactive API docs
# http://127.0.0.1:8000/health
# http://127.0.0.1:8000/docs

# Run the complete backend test suite
python -m pytest -q tests

# Run one test file or one test function
python -m pytest -q tests/test_anomaly_detection.py
python -m pytest -q tests/test_anomaly_detection.py::test_detects_spike_against_previous_window
```

Frontend commands:

```powershell
cd frontend
npm install
npm run dev -- --host 127.0.0.1
npm run build
npm run lint
npm run preview
```

There is currently no frontend test script configured.

Other backend processes used by the application:

```powershell
cd backend
python -m app.seed_demo_users
python modbus_reader.py
python mock_power_meter.py
python dev/tools/modbus_simulator.py --port 1502 --unit-id 1
python ml/prototype.py
```

Database migrations must be executed in numeric order from the repository root after creating `semfs_db` and enabling TimescaleDB:

```powershell
psql -U postgres -d semfs_db -f backend/database/migrations/001_init_schema.sql
psql -U postgres -d semfs_db -f backend/database/triggers/002_triggers_views.sql
psql -U postgres -d semfs_db -f backend/database/migrations/003_sample_data.sql
# Continue through 015...sql in numeric order
```

Follow `README.md` for the complete migration list and environment setup. Database-backed backend checks require a configured `backend/.env` and PostgreSQL/TimescaleDB; do not assume a local database is available.

## Architecture

### FastAPI backend
- `backend/app/main.py` creates the application, configures CORS, starts the scheduled-task loop, registers `/health`, and includes one router per API area.
- `backend/app/routes/` contains HTTP and WebSocket endpoints. Keep route logic thin; put validation in `schemas.py`, authentication/authorization in `deps.py` and `security.py`, and SQL in route modules or database-focused helpers.
- `backend/app/schemas.py` owns Pydantic request/response models and domain validation. It also adapts both legacy `register_map` data and configurable Modbus `register_config` structures.
- `backend/app/database.py` is the request-scoped PostgreSQL connection/dependency. It uses `RealDictCursor`, and routes must commit or roll back explicitly.
- `backend/app/deps.py` validates Bearer JWTs and provides `get_current_user` and `require_roles(...)`. Frontend route permissions and backend endpoint permissions must remain aligned.
- `backend/app/routes/stream.py` implements authenticated WebSocket monitoring at `/monitoring/stream`; the normal REST monitoring implementation is in `routes/monitoring.py`.
- `backend/modbus_reader.py` is a separate async polling process. It reloads enabled meter configuration periodically, polls devices concurrently, stores readings, updates meter status, and dynamically observes the database polling interval.
- `backend/app/modbus_registers.py` owns register decoding and Modbus register validation. `backend/app/polling_config.py` owns validated polling intervals. Changes to meter formats or polling behavior should be implemented in these shared modules rather than duplicated in route code.
- Forecasting uses `backend/app/forecast_models.py`; anomaly detection uses `backend/app/anomaly_detection.py`. Scheduled forecasting and anomaly work is coordinated by `backend/app/scheduled_tasks.py`.
- SQL migrations are append-only ordered files in `backend/database/migrations/`. Trigger and Timescale view SQL belongs in `backend/database/triggers/`.

### React frontend
- `frontend/src/App.tsx` owns route composition. Public auth/support routes are outside `RequireAuth`; protected routes additionally use `RequireRole`.
- `frontend/src/lib/api.ts` owns API base URL resolution, shared response types, bearer-token request headers, error handling, and API method definitions. Add new backend calls here instead of calling `fetch` from individual pages.
- `frontend/src/auth/` owns token persistence, auth state, and route guards. Authentication flows must continue through `AuthProvider` and the unauthorized handler in `api.ts`.
- `frontend/src/lib/features.ts` is the source of truth for feature names, routes, role visibility, and dashboard metadata. `frontend/src/App.tsx` must use `RequireRole` consistently with this table.
- Feature pages live in `frontend/src/pages/`; shared layout and primitives live in `frontend/src/components/layout/` and `frontend/src/components/ui/`.
- `frontend/src/lib/systemSettings.ts`, `frontend/src/lib/i18n.ts`, and `frontend/src/lib/utils.ts` contain shared locale/timezone behavior. New user-facing text should remain Indonesian unless the existing language-setting infrastructure is being changed.

## Repository conventions
- Preserve the separation between FastAPI routers, Pydantic schemas, security/dependencies, and PostgreSQL access. Do not move SQL-heavy implementation into `main.py`.
- Use parameterized SQL (`%s`) and Pydantic constraints/validators for untrusted input. Do not interpolate request values into SQL strings.
- Backend validation errors are Indonesian `HTTPException(detail=...)` values in the existing API style. Domain validation helpers should raise `ValueError` and route-level code should translate failures to the appropriate HTTP status.
- Catch specific database errors where possible, call `conn.rollback()` after a failed transaction, and commit after successful auth/audit mutations. Existing route modules show the expected pattern.
- Frontend TypeScript uses 2-space indentation, single quotes, no semicolons, trailing commas, `interface` for shapes, `type` for unions, and `import type` for type-only imports. PascalCase components/types and camelCase variables match the existing code.
- Use the shared `ApiError` and `ApiError` fallback pattern for frontend requests: prefer `err instanceof Error ? err.message : 'Pesan fallback bahasa Indonesia'`.
- Keep Tailwind utility styling and shared UI components consistent with `frontend/src/components/ui/`.
- Authentication is JWT bearer auth. Do not bypass token handling or role checks in pages, and do not expose protected API operations only through frontend guards.
- Modbus virtual IDs follow the existing validation: 1-247 or 255. Register addresses are zero-based PDU addresses. Register configurations must not overlap for the same register type.
- Device status is derived with stale-read rules in `backend/app/device_status.py`; status observed by the Modbus reader and effective status shown by APIs should remain consistent.
- Synthetic forecasting data is fallback/test training data only. Do not label it as real meter production data or use it for metrics unless the existing forecast route explicitly falls back to sample data.
- Never commit `backend/.env`, `frontend/.env`, passwords, JWT secrets, SMTP credentials, or other secrets. Use `.env.example` files and keep sensitive values local.
- Avoid new dependencies unless an existing project utility cannot reasonably meet the need.
