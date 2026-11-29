-- =====================================================================
-- CodePulse – PostgreSQL schema
-- Applied automatically by the backend on start when DB_DRIVER=postgres
-- (idempotent: safe to run many times). Can also be run by hand:
--   psql "$DATABASE_URL" -f database/schema.sql
-- =====================================================================

CREATE TABLE IF NOT EXISTS users (
  id             UUID PRIMARY KEY,
  name           VARCHAR(60)  NOT NULL,
  email          VARCHAR(254) NOT NULL UNIQUE,
  password_hash  TEXT         NOT NULL,
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
  extra          JSONB        NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS projects (
  id                  UUID PRIMARY KEY,
  owner_id            UUID         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name                VARCHAR(80)  NOT NULL,
  description         VARCHAR(200) NOT NULL DEFAULT '',
  language            VARCHAR(20),
  language_label      VARCHAR(40),
  ci_token            VARCHAR(64)  NOT NULL UNIQUE,
  latest_analysis_id  UUID,
  created_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
  extra               JSONB        NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_projects_owner ON projects(owner_id, updated_at DESC);

-- One row per analysis run (a "version" of a project). Light data used by lists and the dashboard.
CREATE TABLE IF NOT EXISTS analysis_runs (
  id          UUID PRIMARY KEY,
  project_id  UUID        NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  owner_id    UUID        NOT NULL REFERENCES users(id)    ON DELETE CASCADE,
  status      VARCHAR(20) NOT NULL DEFAULT 'completed',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  source      JSONB       NOT NULL DEFAULT '{}'::jsonb,  -- uploaded file names, sizes, SHA-256, storage folder
  summary     JSONB       NOT NULL DEFAULT '{}'::jsonb,  -- headline metrics
  health      JSONB       NOT NULL DEFAULT '{}'::jsonb,  -- overall, codeQuality, maintainability, reliability, status
  extra       JSONB       NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_runs_project ON analysis_runs(project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_runs_owner   ON analysis_runs(owner_id, created_at);

-- Heavy results of a run (1 : 1 with analysis_runs).
CREATE TABLE IF NOT EXISTS analysis_details (
  id               UUID PRIMARY KEY REFERENCES analysis_runs(id) ON DELETE CASCADE,
  project_id       UUID  NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  owner_id         UUID  NOT NULL REFERENCES users(id)    ON DELETE CASCADE,
  metrics          JSONB NOT NULL DEFAULT '{}'::jsonb,
  files            JSONB NOT NULL DEFAULT '[]'::jsonb,
  uml              JSONB NOT NULL DEFAULT '{}'::jsonb,
  smells           JSONB NOT NULL DEFAULT '[]'::jsonb,   -- code issues
  recommendations  JSONB NOT NULL DEFAULT '[]'::jsonb,
  patterns         JSONB NOT NULL DEFAULT '[]'::jsonb,
  warnings         JSONB NOT NULL DEFAULT '[]'::jsonb,
  skipped          JSONB NOT NULL DEFAULT '[]'::jsonb,
  extra            JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_details_project ON analysis_details(project_id);

CREATE TABLE IF NOT EXISTS pipeline_runs (
  id              UUID PRIMARY KEY,
  project_id      UUID        NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  owner_id        UUID        NOT NULL REFERENCES users(id)    ON DELETE CASCADE,
  source          VARCHAR(10) NOT NULL CHECK (source IN ('manual', 'github', 'webhook')),
  status          VARCHAR(10) NOT NULL CHECK (status IN ('success', 'failed', 'running', 'cancelled')),
  branch          VARCHAR(80) NOT NULL DEFAULT 'main',
  commit          VARCHAR(40) NOT NULL DEFAULT '',
  duration_sec    INTEGER     CHECK (duration_sec IS NULL OR duration_sec >= 0),
  tests           JSONB,                                  -- { passed, failed, total }
  failure_reason  VARCHAR(300) NOT NULL DEFAULT '',
  external_id     VARCHAR(80)  NOT NULL DEFAULT '',
  started_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  extra           JSONB        NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_pipeline_project ON pipeline_runs(project_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_pipeline_owner   ON pipeline_runs(owner_id, started_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_pipeline_external ON pipeline_runs(project_id, external_id) WHERE external_id <> '';

CREATE TABLE IF NOT EXISTS activities (
  id          UUID PRIMARY KEY,
  owner_id    UUID        NOT NULL REFERENCES users(id)    ON DELETE CASCADE,
  project_id  UUID                 REFERENCES projects(id) ON DELETE CASCADE,
  type        VARCHAR(20) NOT NULL,
  title       VARCHAR(120) NOT NULL,
  detail      TEXT        NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  extra       JSONB       NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_activities_owner ON activities(owner_id, created_at DESC);

-- ---------------------------------------------------------------------
-- Reporting views: query code issues and recommendations as plain rows
--   SELECT type, severity, COUNT(*) FROM code_issues GROUP BY 1, 2;
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW code_issues AS
SELECT d.id                      AS analysis_id,
       d.project_id,
       s ->> 'id'                AS issue_id,
       s ->> 'type'              AS type,
       s ->> 'severity'          AS severity,
       s ->> 'file'              AS file,
       (s ->> 'line')::int       AS start_line,
       (s ->> 'endLine')::int    AS end_line,
       s ->> 'entity'            AS entity,
       (s ->> 'value')::numeric  AS value,
       (s ->> 'threshold')::numeric AS threshold
FROM analysis_details d
CROSS JOIN LATERAL jsonb_array_elements(d.smells) AS s;

CREATE OR REPLACE VIEW recommendations AS
SELECT d.id                       AS analysis_id,
       d.project_id,
       r ->> 'id'                 AS recommendation_id,
       r ->> 'smellId'            AS issue_id,
       r ->> 'title'              AS title,
       r ->> 'category'           AS category,
       r ->> 'effort'             AS effort,
       r ->> 'severity'           AS severity,
       (r ->> 'priority')::numeric AS priority
FROM analysis_details d
CROSS JOIN LATERAL jsonb_array_elements(d.recommendations) AS r;
