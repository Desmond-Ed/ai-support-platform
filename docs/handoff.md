# Engineering Handoff

## Current state

The active implementation branch is `phase14-hardening` (branched from
`audit/baseline` on top of `main` after Phases 10–12d and PR #15's Phase 14
Final Acceptance Gate). The repository (customer-to-agent workflow, operational
analytics, realtime notifications, route role matrix, groundedness evaluation,
prompt-injection quarantine, audit visibility, and knowledge moderation) is
implemented and verified locally and in hosted CI. Deployment preparation
targets Vercel + Render + Neon + Aiven Valkey; see `docs/deployment.md`.

- Backend: Node.js/Express/TypeScript under `backend/`, API prefix `/api`.
- Frontend: React/Vite under `frontend/`.
- AI service: Python/FastAPI under `ai-service/`.
- Development Compose stack: frontend `5173`, backend `4000`, AI `8000`,
  PostgreSQL `5432`, Redis `6380`.
- Isolated E2E Compose stack: frontend `5174`, backend `4001`, AI `8001`,
  PostgreSQL `5433`, Redis `6381`.

Do not use the development database for E2E runs, and do not reset its volumes.

## Validate code

```powershell
cd backend
npm test
npm run test:integration   # requires isolated PostgreSQL on localhost:5433
npm run build
npm run lint

cd ..\frontend
npm run build
npm run lint

cd ..\ai-service
..\.venv\Scripts\python.exe -m pytest -q
..\.venv\Scripts\python.exe -m ruff check .
```

## Run the isolated E2E stack

```powershell
# From the repository root
docker compose -f docker-compose.e2e.yml up -d --build --wait
docker compose -f docker-compose.e2e.yml exec -T backend npx prisma migrate deploy
docker compose -f docker-compose.e2e.yml exec -T backend npm run db:seed:e2e

cd e2e
npm test
```

From `e2e/`, `npm run test:ci` performs the same sequence. Tear down with
`npm run stack:down`. The AI service points at a deterministic local stub; no
paid provider credentials are needed.

## E2E architecture

- Specs live in `e2e/*.spec.ts`; shared helpers live in `e2e/support/`.
- `global-setup.ts` waits for backend health, waits for a unique refund fixture
  to ingest, then approves it through the moderation API before chat tests.
- The deterministic stub returns token-aware lexical embeddings. Its control
  endpoint (`http://localhost:8082/control/fail-embeddings`) fails an exact
  embedding input count; the retry test uses a 13-chunk document so concurrent
  chat embedding does not fail. `operations.spec.ts` is serial within its file.
- Login helpers wait for `data-testid="app-shell"`, a matching
  `data-authenticated`/`data-role`, and a confirmed `/api/users/me` session
  before reloading. Do not replace this with fixed sleeps.
- Realtime readiness uses `data-socket-connected`; customer chat readiness uses
  `data-loaded` and `data-subscribed`.
- Unique customers are created per test; shared mutable notification state is
  avoided. Dynamic agents are registered then promoted by an admin.
- `SIMULATE_AI_OUTAGE` makes the stub return HTTP 500 so the suite verifies the
  persisted degraded escalation rather than a fake AI reply.
- Prisma 7 uses the repository-root `backend/prisma.config.ts` with
  `import 'dotenv/config'`. Migration commands must run where that config is
  discoverable (the backend working directory/container).

## Important implementation notes

- Deployment target is Vercel (frontend), Render free Docker Web Services
  (backend and AI service), Neon Postgres/pgvector, and a flat-rate Redis with
  `noeviction` (Aiven Valkey preferred). Render free services cold-start, so
  do not add keep-alive pings; the AI retry paths tolerate a cold start.
- The AI service binds `${PORT:-8000}` in `Dockerfile.prod`; the backend reads
  `PORT` from `backend/src/config/env.ts`. Render injects the port for both.
- Use the Neon pooled URL (`-pooler`) for the running backend and AI service,
  and the direct URL for `prisma migrate deploy`. `backend/prisma.config.ts`
  prefers `DATABASE_URL_UNPOOLED` and falls back to `DATABASE_URL`.
- `EMBEDDINGS_PROVIDER` selects `gemini` (default, `gemini-embedding-001`) or
  `openai` (`text-embedding-3-small`); both are 1536-dimensional. Gemini uses
  `RETRIEVAL_DOCUMENT`/`RETRIEVAL_QUERY`, output dimensionality 1536, and L2
  normalization. `GEMINI_API_KEY` is required for the default; `OPENAI_API_KEY`
  is only required when chat or embeddings use OpenAI. Never mix embedding
  spaces in one database. Chat settings are `LLM_PROVIDER`, `DEEPSEEK_*`
  (direct), and `LLM_BASE_URL`/`LLM_API_KEY`/`LLM_MODEL` (generic).
- AI `/api/health` is dependency-free; `/api/ready` checks the database,
  pgvector extension, LLM config, and embeddings config without provider calls
  and returns `503` when any check fails.
- Production seeding requires explicit `SEED_ADMIN_EMAIL` and
  `SEED_ADMIN_PASSWORD`; it creates only that admin and never the known
  development accounts.
- Non-breaking `npm audit fix` was applied to `backend` and `frontend` on
  `phase14-hardening`:
  - Backend dependencies (production and dev): 0 critical, 0 moderate, 3 high
    (all transitive via `effect` <=3.22.0 -> `@prisma/config` -> `prisma` CLI,
    whose only npm-suggested fix is a breaking downgrade to `prisma@6.12.0`).
    `@prisma/client`, `@prisma/adapter-pg`, and `prisma` are aligned on `7.10.1`,
    and `vitest` / `@vitest/coverage-v8` are aligned on `4.1.12`.
  - Frontend dependencies: 0 critical, 3 high (all transitive via `ws` ->
    `engine.io-client` -> `socket.io-client`, whose only npm-suggested fix is a
    breaking downgrade to `socket.io-client@4.2.0`; `ws` is Node-only and not
    used for browser WebSockets).
- Per-instance HTTP rate limiting (`backend/src/middleware/rateLimit.ts`) is
  enabled on `/api` (`RATE_LIMIT_API_MAX`, default 300/min) and `/api/auth`
  (`RATE_LIMIT_AUTH_MAX`, default 30/min, skipping `/logout`), exempting
  `/api/health`, and disabled by default only when `NODE_ENV=test`. JSON request
  bodies are capped at `1mb` with explicit `413`/`400` responses in
  `errorHandler.ts`, and `trust proxy` is set to `1` in production.
- BullMQ ingestion uses 4 attempts with exponential backoff starting at 30s.
  Python only marks `FAILED` on the final attempt; the worker reconciles a
  still-`PENDING`/`PROCESSING` document if the final HTTP attempt is aborted.
  A Node-owned periodic reconciliation sweep (`startKnowledgeReconciliationSweep`,
  every 5 minutes with a 15-minute staleness threshold) also marks stale
  unfinished documents `FAILED` if their BullMQ job was lost or ended without
  updating the database.
- Topic classification uses the BullMQ-safe colon-free job ID
  `classify-<conversationId>` (fixed from `classify:<conversationId>`, which
  BullMQ v6 rejected with `Custom Id cannot contain :`).
- Refresh tokens are stored as SHA-256 hashes; rotation uses a conditional
  revoke so concurrent requests cannot rotate one token twice.
- Registration never accepts a role and creates CUSTOMER accounts.
- Access-token roles are stateless and can remain stale until expiry.
- Knowledge document creation persists PENDING before enqueueing ingestion with
  a deterministic job ID and writes a submission audit. If initial enqueue fails,
  the document is marked `FAILED` only while it is still `PENDING` at ingestion
  attempt `0`, and the failure audit is written only when that conditional state
  update applies.
- Retrieval requires `status = READY AND moderationStatus = APPROVED`.
  Moderation is Node-owned and uses `moderationVersion`; approval requires ready
  ingestion, reject requires a reason, archive removes retrieval access, and
  restore returns to review.
- Retry is only valid from `FAILED`; Node checks BullMQ state, claims the
  document, increments `ingestionAttempt`, enqueues a unique retry job, and
  restores `FAILED` on enqueue failure. Python never writes moderation/audit.
- Ticket assignment and status transitions lock the ticket row, treat duplicate
  same-target requests as no-ops, and serialize competing changes. Concurrent
  different-agent assignments and competing status changes produce contiguous
  audit chains; forced audit failures roll back assignment, ticket, and
  conversation state.
- Express 5 makes `req.query` a getter. `validateQuery` replaces it with
  `Object.defineProperty`; do not mutate it directly.
- Audit metadata is allowlisted and scalar/type-validated. Content, credentials,
  and tokens must never be added to audit metadata.
- Admin date filters keep draft inputs separate from applied ranges: audit dates
  apply via Apply dates/Clear dates, analytics presets apply immediately, and
  analytics Apply re-applies the draft range (including a reload when unchanged).
- Escalation is Node-owned. `ensureEscalation` creates one ticket and, when
  requested, one SYSTEM handoff message. Repeated handoffs do not duplicate
  either. The degraded and AI-escalation paths add the handoff message; manual
  handoff does too; state-only escalation does not.
- The refresh cookie path is `/api/auth`.
- Docker and local development must not both bind the same host port.

## Validation status

- Backend: 21 test files / 168 Vitest tests pass (`74.69%` stmts, `61.25%`
  branch, `64.89%` funcs, `74.93%` lines), TypeScript build, `typecheck:seed`,
  and ESLint (0 errors, 0 warnings) pass on `phase14-hardening`.
- Backend integration: 11+ DB-backed tests previously passed against isolated
  PostgreSQL on `main` / CI; not re-run in this branch pass (isolated E2E stack
  was not started).
- AI service: 96 passed, 1 skipped (opt-in pgvector DB integration test) with
  `90.26%` combined coverage (>= 88% threshold); Ruff passes.
- Frontend: TypeScript/Vite build and ESLint pass.
- E2E: Playwright suite was not re-run on `phase14-hardening` (previous CI runs
  on `main` passed; re-run against `docker-compose.e2e.yml` before merge).
- Migration: no new schema migration in `phase14-hardening`; existing 4
  migrations previously verified on clean and forward upgrade paths.
- Known Phase 14 Acceptance Gate gaps remaining:
  - Item 4 (browser storage): `frontend/src/App.tsx` still persists `accessToken`,
    `userRole`, and `userId` in `localStorage` (and `e2e/support/fixtures.ts`
    asserts it); removing `localStorage` storage requires touching auth refresh
    hydration and E2E fixtures with owner confirmation.
  - Item 16 (dependency audit): remaining breaking-only transitive advisories in
    `prisma` (`effect`) and `socket.io-client` (`ws`).
  - Item 18 (hosted deploy): no hosted Render/Neon/Vercel/Valkey deployment has
    been executed yet; Aiven Valkey `noeviction` and live TLS handshakes remain
    unverified against provider accounts.
- Remaining future work: hosted deployment secrets & verification, external
  tracing, durable cost aggregation (Phase 15), and distributed Redis-backed
  rate limiting if scaling horizontally across multiple backend replicas.
