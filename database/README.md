# Database

CodePulse supports two storage drivers behind one interface (`backend/src/db/`):

| Driver | Setting | When to use |
|---|---|---|
| JSON file | `DB_DRIVER=json` (default) | Demos, grading, development. Zero setup; data in `backend/data/db.json`. |
| PostgreSQL | `DB_DRIVER=postgres` + `DATABASE_URL` | Real use. Tables, keys and indexes from [`schema.sql`](schema.sql). |

Both drivers pass the same automated contract and API tests.

## Tables

```
users 1 ──< projects 1 ──< analysis_runs 1 ── 1 analysis_details
  │            │
  │            ├──< pipeline_runs
  └──< activities >── (0..1) projects
```

| Table | Holds | Key columns |
|---|---|---|
| `users` | Accounts | `id` PK, `email` UNIQUE, `password_hash` (bcrypt) |
| `projects` | A code base under analysis | `owner_id` → users, `ci_token` UNIQUE, `latest_analysis_id` |
| `analysis_runs` | One analysis per upload (a version) | `project_id` → projects, `summary` / `health` / `source` JSONB |
| `analysis_details` | Heavy results of a run (1 : 1) | `id` → analysis_runs, `metrics`, `uml`, `smells`, `recommendations`, `patterns` JSONB |
| `pipeline_runs` | CI/CD builds | `project_id` → projects, `status` CHECK, UNIQUE (`project_id`, `external_id`) |
| `activities` | Timeline events | `owner_id` → users, `project_id` → projects (optional) |

Every foreign key is `ON DELETE CASCADE`: deleting a project removes its runs, details, builds and activities.
Each table also has an `extra JSONB` column, so a new field added in code is stored without a migration.

### Reporting views

Results are stored as JSONB for speed; two views expose them as plain rows:

```sql
-- issues by type and severity across all projects
SELECT type, severity, COUNT(*) FROM code_issues GROUP BY 1, 2 ORDER BY 3 DESC;

-- top 5 recommendations of the newest run of each project
SELECT r.* FROM recommendations r
JOIN projects p ON p.latest_analysis_id = r.analysis_id
ORDER BY r.priority DESC LIMIT 5;
```

## Setup

1. Start PostgreSQL. With Docker, from the project root: `docker compose up -d` (user, password and database are all `codepulse`).
2. In `backend/.env`: `DB_DRIVER=postgres` and `DATABASE_URL=postgres://codepulse:codepulse@localhost:5432/codepulse`.
3. `cd backend && npm run db:init` (or just `npm start`; the schema is applied automatically and is safe to re-run).
4. Optional: `npm run db:migrate-json` copies an existing `data/db.json` into PostgreSQL (re-runnable, skips rows already copied).

Manual alternative: `psql "$DATABASE_URL" -f database/schema.sql`.
