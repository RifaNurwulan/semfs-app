# AGENTS.md

SEMF = FastAPI/PostgreSQL/TimescaleDB backend + React 19/TypeScript/Vite/Tailwind 4 frontend. No Cursor rules exist; conventions below mirror `.github/copilot-instructions.md` and the root `README.md`. UI copy is mostly Indonesian.

## Commands (PowerShell)
- Backend: `cd backend; .\venv\Scripts\Activate.ps1; pip install -r requirements.txt; uvicorn app.main:app --reload` (create venv with `py -3 -m venv venv` first).
- Frontend: `cd frontend; npm install; npm run dev`; typecheck/build: `npm run build`; lint: `npm run lint` (known baseline: unused `_namespace` in `src/lib/i18n.ts`).
- Smoke check: `curl.exe http://127.0.0.1:8000/health`; requires configured `.env` and local DB — never assume a DB is available.
- Tests: none configured (no test files, no pytest/Vitest deps); do not claim tests passed. Verify with `/health`, `npm run build`, and `npm run lint`.
- Single test (only after adding pytest): from `backend/` with venv active, `python -m pytest backend/tests/test_module.py::test_name`.
- DB changes: add ordered SQL files under `backend/database/migrations/` (or `triggers/`); do not rewrite applied migrations.

## Style
- Python: PEP 8, `snake_case` functions/vars, `UPPER_CASE` constants, `PascalCase` Pydantic models; keep routes, schemas, security/deps, and DB access separated; raise `HTTPException` for API errors, commit explicitly, and parameterize SQL with `%s`.
- TypeScript: 2-space indent, single quotes, no semicolons, trailing commas in multiline literals; `PascalCase` components/pages, `camelCase` functions/vars, `kebab-case` lib/context files.
- Imports: stdlib/external before relative; use `import type { ... }` under `verbatimModuleSyntax`; avoid unused imports/locals (`tsc -b` and ESLint enforce this).
- Types: define shared API payloads in `frontend/src/lib/api.ts`, avoid `any`, keep RBAC in `frontend/src/lib/features.ts` and guards in `frontend/src/auth/`; never bypass role checks or token handling in `AuthProvider`/`tokenStorage`.
- Error handling: use `ApiError` and centralized `request()` in the frontend; surface translated Indonesian messages; never log/commit secrets or `.env` files.
- SQL: uppercase keywords; keep migrations idempotent where possible. Avoid new dependencies unless existing utilities cannot meet the need.
