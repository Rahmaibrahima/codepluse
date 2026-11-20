# CodePulse

Software-project analysis platform: upload code → health score, code smells, UML class diagrams, refactoring advice, CI/CD insights.
Backend: **Node.js + Express**. Frontend: your Neon UI (`public/`), wired to the API. **Nothing is shown unless it comes from the database.**

## Run it (VS Code)

```bash
cd CodePulse
npm install
cp .env.example .env        # Windows: copy .env.example .env   (then set JWT_SECRET)
npm start                   # → http://localhost:3000
```
Open the page, click **Create account**, then **New project** and upload a ZIP (or files / a folder).
`npm run dev` restarts on file changes. `npm test` runs the analysis-engine checks on `tests/samples`.
Requires Node 18+ (Node 20+ recommended).

## What each feature does

| Proposal feature | Where |
|---|---|
| Upload project (ZIP / files / folder, validation, clear errors) | `src/middleware/upload.js`, `src/services/analysis/fileLoader.js` |
| Code quality: LOC, complexity, nesting, duplication, coupling, 12 smell types | `src/services/analysis/{parsers,smells,metrics}.js` |
| UML class diagrams (6 relationship types, patterns, export SVG/PNG/Mermaid/PlantUML) | `src/services/analysis/uml.js`, `public/js/uml.js` |
| Refactoring recommendations (ranked, step-by-step, before/after) | `src/services/analysis/recommendations.js` |
| CI/CD analytics (manual log, GitHub Actions import, webhook for any CI) | `src/services/cicd.js`, `src/routes/pipeline.js` |
| Health dashboard (0–100 score, trend, activity) | `src/services/analysis/health.js`, `src/routes/stats.js` |
| Auth & isolation (bcrypt, JWT, per-user data, rate limits, helmet CSP) | `src/middleware/auth.js`, `src/routes/auth.js` |

**Languages:** JavaScript (real AST via acorn), Java, C#, C/C++ (incl. `.h` + `.cpp` linking), Python.
Broken or unparsable files never crash an analysis: they are reported as warnings and the rest is analysed.

### AI features
Three AI features exist: **project review**, **"explain this fix for my code"**, and the **UML assistant** (type "focus on Order", "inheritance only", "hide attributes"…).
- Without a key they run on a built-in rule-based engine (fully working, offline).
- With `ANTHROPIC_API_KEY` in `.env` they use Claude (model via `ANTHROPIC_MODEL`). Only metrics, class names and the short snippet of the selected issue are sent.

## Plugging in your database later

All data access goes through `src/db/index.js`. The app uses 7 tiny async methods
(`insert, findById, find, count, update, delete, deleteWhere`), documented at the top of `src/db/adapters/jsonFile.js`.
Today it uses a JSON file (`data/db.json`, starts **empty**). To use MongoDB/PostgreSQL/MySQL:
1. Create `src/db/adapters/yourdb.js` implementing those methods.
2. Register it in the `switch` in `src/db/index.js` and set `DB_DRIVER=yourdb`.

Collections (design your tables around these): `users, projects, analyses, analysisDetails, pipelineRuns, activities`
(field lists are in the comment in `src/db/index.js`). Uploaded files are kept under `storage/` (replace with S3 etc. in `projectService.persistUploads`).

## API (all JSON, `Authorization: Bearer <token>`)

```
POST /api/auth/register | /login          GET /api/auth/me
GET/POST /api/projects                    GET/PATCH/DELETE /api/projects/:id
GET/POST /api/projects/:id/analyses       (POST = upload a new version, multipart field "files")
GET /api/analyses/:id   /smells   /recommendations   /uml[?format=mermaid|plantuml]   /report[?format=json]
POST /api/analyses/:id/ai/review | /ai/refactor {smellId} | /ai/uml {prompt}
GET/POST /api/projects/:id/pipeline       POST .../pipeline/import-github {repo, branch?, token?}
POST /api/ci/webhook/:token               (no login; called by your CI; token shown on the CI/CD page)
GET /api/stats/overview    GET /api/activity    GET /api/health
```

## Tuning
Thresholds (long method, complexity, nesting, …) are in `src/config.js → thresholds`. A smell is raised when a value is *greater* than the number.

## Project layout
```
server.js              entry point            public/            your UI (index.html, styles.css) + app.css + js/
src/app.js             express setup          public/js/views/   one file per screen
src/routes/            REST endpoints         public/js/uml.js   UML layout + SVG renderer
src/services/analysis/ the analysis engine    tests/             engine smoke test + sample code
```
