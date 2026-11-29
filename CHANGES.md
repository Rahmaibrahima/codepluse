# Changes in this version

Reviewed, tested end to end (API + browser UI on both databases) and completed.

## Bugs fixed
| # | Problem | Fix |
|---|---|---|
| 1 | `PATCH /api/projects/:id` with no body crashed with HTTP 500 | Validates the body; returns 400 "Send a new name and/or description." |
| 2 | Unknown `/api/...` URLs answered 401 "Please sign in" instead of 404 | Auth is now applied per route; unknown routes return 404 |
| 3 | The CI webhook was also reachable at an undocumented second address (`/api/webhook/:token`) | Webhook has one address only: `POST /api/ci/webhook/:token` |
| 4 | README said 12 smell types; the engine has 11 | Corrected |
| 5 | README linked to the Level 1 DFD, but its files had been deleted | Files restored in `docs/diagrams/` |

## Added
- **PostgreSQL support** (`DB_DRIVER=postgres`): `backend/src/db/adapters/postgres.js`, schema with foreign keys, cascading deletes, indexes, CHECK constraints and two reporting views in `database/schema.sql`.
- `npm run db:init` (create tables) and `npm run db:migrate-json` (copy JSON data into PostgreSQL).
- `docker-compose.yml`: PostgreSQL 16 with one command.
- **Edit project** screen (name, description) on the Code analysis page. Previously API only.
- **100 automated tests** (`npm test`): full REST API on both databases, database contract, analysis engine.
- `AUTH_RATE_LIMIT` setting (default 30 attempts / 15 min).
- Run guide and troubleshooting in `README.md`; `database/README.md`; `tests/README.md`.

## Unchanged
Analysis engine, UI design, API contract (all existing endpoints and responses are the same). JSON remains the default database, so the project still runs with no setup.
