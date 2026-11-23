# CodePulse — System Diagrams

| File | Description |
|---|---|
| `01-context-diagram.*` | Context diagram (Level 0 DFD): CodePulse as a single process with its external entities |
| `02-dfd-level-1.*` | Level 1 DFD: the 5 main processes, 5 data stores and all data flows |

Formats: `.png` (for slides/reports), `.svg` (scalable), `.drawio` (editable in [diagrams.net](https://app.diagrams.net)).

## Notation (Yourdon / DeMarco)

| Symbol | Meaning |
|---|---|
| Rectangle | External entity (User, CI/CD Service) |
| Circle | Process, numbered (0, 1.0 … 5.0) |
| Open-ended rectangle with ID | Data store (D1 … D5) |
| Labelled arrow | Data flow |

## Level 1 processes ↔ proposal features

| Process | Proposal feature |
|---|---|
| 1.0 Manage Account, Projects & Code Upload | 1. Project management and source-code upload |
| 2.0 Analyze Source Code | 2. Automated code-quality analysis |
| 3.0 Generate UML & Refactoring Advice | 3. UML class diagrams + 4. Refactoring recommendations |
| 4.0 Collect CI/CD Data | 5. Basic CI/CD analytics |
| 5.0 Build Health Dashboard & Report | 6. Project health dashboard and reports |

## Balancing check (Level 0 = Level 1)

| External flow | Context diagram | Level 1 |
|---|---|---|
| User → account details, project details + source code | → 0 | → 1.0 |
| User → manual build records | → 0 | → 4.0 |
| CI/CD Service → build & test results | → 0 | → 4.0 |
| health score + dashboard, issues, UML, recommendations, report → User | 0 → | 5.0 → |

Every data store has at least one input and one output; no flow connects two data stores or two external entities directly.

## Regenerating

The diagrams are generated from one model so all formats stay identical:

```bash
pip install playwright && playwright install chromium
python generate_dfd.py .
python render_png.py "$PWD/01-context-diagram.svg" "$PWD/02-dfd-level-1.svg"
```
