# AGENTS.md: Project 33, AI-Powered Customer Support Platform

Read this file and the docs listed below before doing anything. If this file conflicts with what you see in the code, say so. Do not silently pick one.

## Source of truth

Read these first, in this order:
1. `docs/handoff.md` (current state, what is in progress)
2. `docs/project-plan.md` (phases and completion gates)
3. `docs/architecture.md`
4. `docs/database.md`
5. `docs/ai.md` (Node to Python boundary decisions)

The docs can lag the code. When they disagree, report it and trust the code and test output over the docs.

## Approved stack (do not deviate without my explicit approval)

- Frontend: React, Vite, TypeScript, Tailwind CSS
- Backend: Node.js, Express, TypeScript, Prisma 7 (with the pg driver adapter)
- Database: PostgreSQL 16 with pgvector
- Auth: JWT access tokens plus refresh tokens in httpOnly cookies
- Real-time: Socket.IO
- Cache and queue: Redis, BullMQ
- AI service: Python, FastAPI, LangChain or LlamaIndex, RAG
- Testing: Vitest, pytest, Playwright
- Infra: Docker, Docker Compose, GitHub Actions
- Hosting: Render and Neon were explicitly approved as a deviation from Railway. Any other change needs approval.

## Architecture rules (never blur these)

1. Node owns application state: users, auth, tickets, conversations, notifications. Python owns AI processing only. Python must not write application state.
2. The Node to Python call must have a timeout and a degraded path. If the AI service is down or slow, the customer gets a clear fallback and the conversation can be escalated to a human. Never hang or return a raw 500.
3. Role-based auth (CUSTOMER, AGENT, ADMIN) on every relevant endpoint. Never trust a client-supplied role or user ID. Self-registration creates CUSTOMER only.
4. The RAG layer must not invent policies or facts. If the knowledge base does not support an answer, state uncertainty and escalate to a human.
5. No hard-coded secrets. Environment variables only. Never read, print, or commit `.env`. Only `.env.example` is allowed in the repo.
6. Notifications reuse the existing Socket.IO events (`ticket_updated`, `agent_assigned`, `notification`). Do not invent a new event system.

## Working rules

- Do not claim anything is done, working, or tested without showing the command and its output.
- Work in small steps. One concern per change.
- Write or update the test first for any bug fix or new behavior.
- Before editing, state your plan in a few lines. Wait for confirmation if the change touches auth, migrations, the AI boundary, or the stack.
- Never run `prisma migrate reset`, `docker compose down -v`, `git reset --hard`, `git push --force`, or delete data without asking.
- Show the migration SQL and wait for approval before applying any migration.
- Do not add dependencies without saying why and checking for known advisories.
- After each change: run the relevant tests, check the logs, and report the result honestly, including failures.

## Modes

**Build mode** (default when I ask for a feature or fix): follow the rules above, finish with a short implementation report: what changed, files touched, tests run with output, anything unverified.

**Audit mode** (when I say "audit" or "read-only"): do not edit files or change state. Report findings as: ID, file:line, what is wrong, evidence (short quote), severity (critical, high, medium, low), suggested fix. No finding without a file:line. Mark anything unverified as UNVERIFIED. Do not praise the code. End with a 1 to 5 score and the three biggest risks.

**Reviewer mode** (when I say "review"): assume the executor's claims are wrong until checked. Read the diff, run the tests yourself, and test the failure paths. Do not rely on the author's summary.

## Repo map

- `backend/`: Node, Express, Prisma
- `frontend/`: React, Vite
- `ai-service/`: FastAPI, RAG
- `e2e/`: Playwright
- `docker/` and `docker-compose.yml`: local environment
- `knowledge-base/`: source documents for RAG
- `docs/`: living documentation

## Environment notes

- Development is on Windows with Docker Desktop and WSL2.
- New files under a bind-mounted directory are sometimes not picked up by `tsx watch`. If a route seems missing, run `docker compose up --build` before concluding the code is wrong.
- Before trusting a failed test, confirm the running container mounts the checkout that has your edits.
- Prisma 7 has a known bug where `datasource.url` is not read from config for `migrate dev` and `migrate deploy`. The `--url` flag works for those two. `migrate reset` has no flag workaround, so ask me before doing it.
- Verify these notes against the current repo and Prisma version before relying on them.

## Definition of done

A change is done only when:
1. Tests pass and the output is shown.
2. No new secrets, no new unvalidated input, no unguarded routes.
3. Relevant docs are updated (`docs/handoff.md`, and `docs/ai.md` for any Node to Python boundary decision: why sync or queued, what happens when the AI service is down or slow, how each service scales).
4. `git status` and `git diff` are clean of unrelated changes.

## Out of scope

Voice input, multi-language, PWA, and other bonus ideas are future work. Note them in the docs, do not build them.
