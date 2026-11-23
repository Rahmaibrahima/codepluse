# CodePulse

**A web-based software engineering analysis and project health platform.**
CF313 Software Engineering · Faculty of Computers and Information Technology · Academic Year 2026/2027

Upload a source-code project and CodePulse returns a health score, software metrics, detected code smells, an automatically generated UML class diagram, ranked refactoring recommendations and basic CI/CD analytics, all in one dashboard.

![Level 1 DFD](docs/diagrams/02-dfd-level-1.png)

## Team

| No. | Name | Student ID | Department |
|---|---|---|---|
| 1 | Rahma Ibrahim | 24030234 | AI |
| 2 | Khaled Sabbah | 24030355 | AI |
| 3 | Youssif Almoatasem | 25030536 | CS |

## Main features

| # | Feature (from the proposal) | Status | Where in the code |
|---|---|---|---|
| 1 | Project management and source-code upload (ZIP, files or folder) | Done | `backend/src/routes/projects.js`, `backend/src/middleware/upload.js` |
| 2 | Automated code-quality analysis: LOC, cyclomatic complexity, nesting, duplication, coupling, 12 smell types | Done | `backend/src/services/analysis/` |
| 3 | Automated UML class diagrams (6 relationship types, export SVG/PNG/Mermaid/PlantUML) | Done | `backend/src/services/analysis/uml.js`, `frontend/js/uml.js` |
| 4 | Refactoring recommendations (ranked, step-by-step, before/after) | Done | `backend/src/services/analysis/recommendations.js` |
| 5 | Basic CI/CD analytics (manual build log, GitHub Actions import, CI webhook) | Done | `backend/src/services/cicd.js`, `backend/src/routes/pipeline.js` |
| 6 | Project health dashboard (0–100 score, trend) and downloadable report | Done | `backend/src/services/analysis/health.js`, `backend/src/services/report.js` |

**Supported languages:** JavaScript, Java, C#, C/C++, Python.
Unparsable files never crash an analysis: they are reported as warnings and the rest of the project is analysed.

## Tech stack

- **Backend:** Node.js 18+, Express 5, JWT authentication (bcrypt), Helmet, rate limiting, Multer
- **Frontend:** HTML, CSS and vanilla JavaScript (single-page app, no build step)
- **Storage:** JSON file database behind a small adapter interface (swappable for MongoDB/PostgreSQL/MySQL)

## Repository structure

```
codepulse/
├── backend/            Express REST API + analysis engine
│   ├── server.js       entry point
│   ├── src/routes/     REST endpoints
│   ├── src/services/   analysis engine, UML, recommendations, CI/CD, reports
│   ├── src/db/         database adapter layer
│   └── tests/          engine tests + sample code in 5 languages
├── frontend/           web UI served by the backend
└── docs/
    ├── CodePulse_Project_Proposal.pdf
    ├── diagrams/       Context diagram + Level 1 DFD (.drawio, .png, .svg)
    └── ui-prototype/   original static UI design
```

## Run it locally

Requires **Node.js 18+**.

```bash
cd backend
npm install
cp .env.example .env      # Windows: copy .env.example .env  (then set JWT_SECRET)
npm start                 # open http://localhost:3000
```

Then: **Create account → New project → upload a ZIP** (try the files in `backend/tests/samples`).

| Command | What it does |
|---|---|
| `npm start` | Run the server |
| `npm run dev` | Run with auto-restart on file changes |
| `npm test` | Run the analysis-engine tests |

## System design

| Diagram | Files |
|---|---|
| Context diagram (Level 0 DFD) | [`docs/diagrams/01-context-diagram.png`](docs/diagrams/01-context-diagram.png) · [.drawio](docs/diagrams/01-context-diagram.drawio) |
| Level 1 DFD | [`docs/diagrams/02-dfd-level-1.png`](docs/diagrams/02-dfd-level-1.png) · [.drawio](docs/diagrams/02-dfd-level-1.drawio) |

See [`docs/diagrams/README.md`](docs/diagrams/README.md) for notation and the balancing check between the two levels.

## API overview

All endpoints return JSON and (except register/login, health and the CI webhook) require `Authorization: Bearer <token>`.

```
POST /api/auth/register | /api/auth/login        GET /api/auth/me
GET/POST /api/projects                           GET/PATCH/DELETE /api/projects/:id
GET/POST /api/projects/:id/analyses              (POST = upload a new version, multipart field "files")
GET /api/analyses/:id  /smells  /recommendations  /uml[?format=mermaid|plantuml]  /report[?format=json]
POST /api/analyses/:id/ai/review | /ai/refactor {smellId} | /ai/uml {prompt}
GET/POST /api/projects/:id/pipeline              POST /api/projects/:id/pipeline/import-github
POST /api/ci/webhook/:token                      (called by your CI)
GET /api/stats/overview   GET /api/activity   GET /api/health
```

### Optional AI assistant
Project review, "explain this fix" and the UML assistant run on a built-in rule-based engine by default (fully offline).
Setting `ANTHROPIC_API_KEY` in `backend/.env` switches them to Claude. Only metrics, class names and the selected snippet are sent.

## Configuration

Smell thresholds (long method, complexity, nesting, …) live in `backend/src/config.js → thresholds`.
To use a real database, add an adapter in `backend/src/db/adapters/` implementing `insert, findById, find, count, update, delete, deleteWhere`, register it in `backend/src/db/index.js` and set `DB_DRIVER`.

## Methodology

Agile, iterative and incremental development with Git/GitHub for version control, a prioritised backlog and regular progress reviews (see the proposal in `docs/`).

## License

MIT — see [LICENSE](LICENSE).
