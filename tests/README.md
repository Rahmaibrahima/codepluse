# Tests

The automated tests live in [`backend/tests/`](../backend/tests) and use Node's built-in test runner (no extra tools).

```bash
cd backend
npm test                                    # JSON database (no setup)
TEST_DATABASE_URL=postgres://codepulse:codepulse@localhost:5432/codepulse_test npm test   # + PostgreSQL
```

Windows PowerShell: `$env:TEST_DATABASE_URL="postgres://..."; npm test`.
Use an **empty, separate** database for `TEST_DATABASE_URL`: the PostgreSQL tests drop and recreate their tables.
With the included Docker database, create it once: `docker exec codepulse-db createdb -U codepulse codepulse_test`.

| File | What it checks | Tests |
|---|---|---|
| `api.json.test.js` | The whole REST API over HTTP on the JSON database: auth, projects, uploads, zip-slip protection, analysis results, UML export, reports, AI assistant (offline), CI/CD webhook, dashboard, access control between users, cascade delete | 35 |
| `api.postgres.test.js` | The same 35 tests on PostgreSQL (skipped without `TEST_DATABASE_URL`) | 35 |
| `db-adapters.test.js` | Both database drivers behave identically: insert, find, sort, limit, count, update, delete, invalid ids, dates, nested data | 9 per driver |
| `engine.test.js` | Analysis engine: 5 languages, UML relationship types, 11 smell types, duplicate detection, recommendations, health score, vendor folders, unparsable files | 12 |
| `run.js` | Quick smoke check of the engine on the sample files (`npm run test:smoke`) | – |

Last full run: **100 passed, 0 failed** (JSON + PostgreSQL 16).

Test names map to the SRS requirement IDs (e.g. "authentication (FR-01..FR-04)").
Sample projects in 5 languages are in `backend/tests/samples/`.
