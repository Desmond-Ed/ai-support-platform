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
  - Pending owner risk-acceptance sign-off for those 6 remaining transitive
    advisories (Phase 14 Acceptance Gate item 16):
    1. `effect <=3.22.0` (`GHSA-7589-6fvf-x4pw`, ReDoS in `Schema.TemplateLiteral`):
       pulled in only via `@prisma/config -> prisma` CLI for config/migrations,
       never invoked on untrusted HTTP request input. Revisit when Prisma ships
       a 7.x patch bumping `effect` > 3.22.0 or on a planned Prisma 8 upgrade.
    2. `ws 8.0.0-8.22.2` (`GHSA-37g9-w4hg-h9qr`, pong DoS): pulled in
       transitively by `engine.io-client -> socket.io-client` for Node clients;
       the browser bundle uses native browser `WebSocket`, not Node `ws`.
       Revisit when `engine.io-client` / `socket.io-client` drops the vulnerable
       `ws` range.
- Per-instance HTTP rate limiting (`backend/src/middleware/rateLimit.ts`) is
  enabled on `/api` (`RATE_LIMIT_API_MAX`, default 300/min, skipping `/health`
  and `/auth/*`), `/api/auth` (`RATE_LIMIT_AUTH_MAX`, default 30/min, skipping
  `/logout` and `/refresh`), `/api/auth/refresh` (`RATE_LIMIT_REFRESH_MAX`,
  default 120/min), and per-user on `POST /api/conversations/:id/messages`
  (`RATE_LIMIT_CHAT_MAX`, default 30/min), with IPv6 `/64` prefix normalization,
  fail-closed behavior when the bucket table is full, `morgan` + warning logs
  for rejections, and configurable `TRUST_PROXY` (default `0`; verify hop count
  on Render staging before setting). Disabled by default only when
  `NODE_ENV=test`. Global JSON payloads remain capped at `100kb`, with a `2.5mb`
  parser scoped exclusively to `POST /api/knowledge` (including trailing slash),
  and explicit `413`/`400` responses in `errorHandler.ts`.
- BullMQ ingestion uses 4 attempts with exponential backoff starting at 30s and
  bounded Redis retention (`removeOnComplete`: 24h / 1000 max; `removeOnFail`:
  7d / 1000 max). Python only marks `FAILED` on the final attempt; the worker
  reconciles a still-`PENDING`/`PROCESSING` document if the final HTTP attempt
  is aborted. A Node-owned periodic reconciliation sweep
  (`startKnowledgeReconciliationSweep`, initial run 30s after boot then every
  5 minutes with a 15-minute staleness threshold) also conditionally marks
  stale unfinished documents `FAILED` and records a transactional
  `KNOWLEDGE_INGESTION_RECONCILED_FAILED` system audit when their BullMQ job
  was lost or terminated before updating the database.
- Topic classification uses the BullMQ-safe colon-free job ID
  `classify-<conversationId>` (fixed from `classify:<conversationId>`, which
  BullMQ v6 rejected with `Custom Id cannot contain :`) with the same bounded
  Redis retention (`removeOnComplete`: 24h / 1000 max; `removeOnFail`: 7d /
  1000 max).
- Refresh tokens are stored as SHA-256 hashes; rotation uses a conditional
  revoke so concurrent requests cannot rotate one token twice. Frontend access
  tokens live in React memory only (zero `localStorage`/`sessionStorage`); page
  reloads rehydrate via single-flight `POST /api/auth/refresh` +
  `GET /api/users/me` using the `httpOnly` refresh cookie (`sameSite: 'none';
  secure: true` in production for Vercel/Render cross-site HTTPS, `lax` locally).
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

- Backend unit + coverage: 21 test files / 173 Vitest tests pass (`76.04%`
  stmts, `63.61%` branch, `65.81%` funcs, `76.54%` lines), TypeScript build,
  `typecheck:seed`, and ESLint (0 errors, 0 warnings) pass on
  `phase14-hardening`.
- Backend integration: 2 test files / 29 DB-backed tests pass against isolated
  PostgreSQL (`localhost:5433`) with aligned Prisma `7.10.1`, including
  `knowledge ingestion stale reconciliation persistence`.
- AI service: 96 passed, 1 skipped (opt-in pgvector DB integration test) with
  `90.26%` combined coverage (>= 88% threshold); Ruff passes. Opt-in
  `tests/test_retrieval_integration.py` also passed (`1 passed`) separately
  against the isolated database with `EMBEDDINGS_PROVIDER=openai`.
- Frontend: TypeScript/Vite build and ESLint pass.
- E2E: all 39 Playwright tests passed (`39 passed`, 2 workers) against the
  isolated `docker-compose.e2e.yml` stack, verifying zero browser-storage token
  persistence, httpOnly refresh-cookie reload hydration, logout cookie clearing,
  and live Redis `classify-<conversationId>` topic-classification jobs.
- Migration: no new schema migration in `phase14-hardening`; all 4 committed
  migrations applied cleanly to the isolated E2E PostgreSQL database under
  Prisma `7.10.1`.
- Known Phase 14 Acceptance Gate items remaining:
  - Item 16 (dependency audit): 6 breaking-only transitive advisories in
    `prisma` (`effect`) and `socket.io-client` (`ws`) documented above awaiting
    owner risk-acceptance sign-off.
  - Item 18 (hosted deploy): no hosted Render/Neon/Vercel/Valkey deployment has
    been executed yet; `TRUST_PROXY` hop count on Render, Aiven Valkey
    `noeviction`, and live TLS handshakes remain unverified against provider
    accounts.
- Remaining future work: hosted deployment secrets & verification, external
  tracing, durable cost aggregation (Phase 15), and distributed Redis-backed
  rate limiting if scaling horizontally across multiple backend replicas.
