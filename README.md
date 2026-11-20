# CodePulse

**A Web-Based Software Project Analysis and Improvement Platform**

CodePulse helps developers understand and improve their software projects. A user uploads a project's source code, and the platform analyzes it, detects quality issues, draws a UML class diagram, suggests refactorings, and shows everything in a project health dashboard.

> Course project for **CF313 Software Engineering** and **Web Development**.
> **Status:** In development. This README describes the planned MVP and will be updated as features are implemented and tested.

---

## Features (MVP)

- Create projects and upload source code as a ZIP file (Java in the first version)
- Real code analysis: lines of code, classes, methods, cyclomatic complexity, method length
- Detection of selected code smells (e.g. Long Method, Large Class, Long Parameter List, High Complexity, God Class)
- UML class diagram generated from the uploaded code
- Rule-based refactoring recommendations for each detected issue
- Project health score with an explainable breakdown
- Dashboard with analysis history per project

### Planned later (not part of the MVP)

- Basic CI/CD analytics
- AI-powered explanations of detected issues
- Support for more programming languages
- Sequence and activity diagrams

---

## Technology Stack (planned)

| Layer | Technology |
|---|---|
| Backend | Java 21, Spring Boot |
| Frontend | HTML, CSS, Thymeleaf templates, Mermaid.js (UML rendering) |
| Database | PostgreSQL, Flyway (migrations) |
| Code analysis | JavaParser |
| Testing | JUnit 5, Mockito, Spring Boot Test |
| Tools | Git, GitHub, Maven, Docker (optional) |

The application is a **modular monolith**: one Spring Boot application with separate modules for upload, analysis, UML generation, recommendations, and the health score.

---

## Team and Responsibilities

The work is divided among the three team members:

| Member | Responsibilities |
|---|---|
| **Youssef** | Backend, Frontend |
| **Khaled** | Documentation, Frontend (supporting Youssef), Testing (together with Rahma) |
| **Rahma** | Database, Testing |

| Area | Lead | Support |
|---|---|---|
| Backend | Youssef | |
| Frontend | Youssef | Khaled |
| Database | Rahma | |
| Testing | Rahma | Khaled |
| Documentation | Khaled | |

---

## Repository Structure (planned)

```
codepulse/
├── src/
│   ├── main/
│   │   ├── java/             # Backend source code
│   │   └── resources/
│   │       ├── templates/    # Thymeleaf pages
│   │       ├── static/       # CSS and static assets
│   │       └── db/migration/ # Database migration scripts
│   └── test/                 # Unit and integration tests
├── docs/                     # Requirements, diagrams, reports
├── pom.xml
├── .gitignore
└── README.md
```

---

## Getting Started

> The setup steps below will be completed and verified as the project is built.

**Prerequisites**

- JDK 21
- Git
- PostgreSQL (or Docker to run it)
- An IDE such as IntelliJ IDEA

**Clone the repository**

```bash
git clone https://github.com/<organization-or-user>/codepulse.git
cd codepulse
```

**Run the application**

_To be added once the backend skeleton is in place._

**Configuration and secrets**

Database passwords and any API keys must be stored in environment variables or a local configuration file that is excluded from Git. Never commit secrets to the repository.

---

## Git Workflow

- `main` always contains working code. No direct pushes to `main`.
- Each feature is developed on its own branch, for example `feature/upload`, `feature/analysis`, `feature/ui`.
- Changes are merged through Pull Requests that at least one other team member reviews.
- Commit messages are short and describe the change, for example `Add ZIP upload validation`.
- Tasks are tracked as GitHub Issues.

---

## Documentation

Project documentation (problem statement, requirements, use case diagram, DFDs, class diagram, database design, test plan) is kept in the `docs/` folder and maintained by Khaled. Documentation must always describe what is actually implemented.

---

## License

This project was created for educational purposes at Innovation University.
