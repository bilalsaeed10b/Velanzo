---
name: graphify
description: Summarizes project structure efficiently without reading every file. Use this skill whenever the user wants to understand a codebase, map out a project, analyze repo structure, or get a structural overview. Trigger on phrases like "map this project", "show me the structure", "analyze this codebase", "what does this repo do", "summarize the project", or any request to explore an unfamiliar codebase. Always use this skill before diving into file-by-file analysis — read structure first, files second.
---

# Graphify — Codebase Structure Mapper

Efficiently map project structure without reading every file.

## Strategy: Structure First, Files Second

**Step 1 — Directory tree**
```bash
find . -type f | grep -v node_modules | grep -v .git | grep -v __pycache__ | grep -v dist | sort
```
Or use `ls -R` for a quick overview.

**Step 2 — Read only these files (in order of priority)**
1. `README.md` / `README.rst` — purpose, usage, setup
2. Config files: `package.json`, `pyproject.toml`, `Cargo.toml`, `go.mod`, `pom.xml`, `build.gradle`, `Makefile`, `docker-compose.yml`, `.env.example`
3. Entry points only: `main.*`, `index.*`, `app.*`, `server.*`, `__main__.py`
4. Top-level `__init__.py` or barrel files (not nested ones)

**Step 3 — Skip unless specifically needed**
- Test files
- Lock files (`package-lock.json`, `yarn.lock`, `poetry.lock`)
- Build output / dist directories
- Individual component/module files (summarize by directory instead)

## Output Format

Produce a structural map like this:

```
PROJECT: <name> — <one-line purpose>
STACK: <languages/frameworks>
ENTRY: <main entry point(s)>

STRUCTURE:
src/
  api/        → REST endpoints
  models/     → DB schemas
  services/   → Business logic
  utils/      → Helpers

KEY FILES:
- src/app.py     → App init, middleware setup
- src/config.py  → Env vars, settings
- docker-compose.yml → Postgres + Redis

DEPENDENCIES: <notable ones>
```

Then offer to drill into any specific area the user wants.

## Principles

- Never read every file — that wastes tokens and time
- Infer module purpose from directory names + config before opening files
- One pass through structure > many passes through files
- If stuck, read the file that seems most "central" to the question
