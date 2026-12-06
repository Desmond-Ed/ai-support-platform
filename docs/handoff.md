# Engineering Handoff

## Current state

The active branch is `main` (PR #16 merged `phase14-hardening` into `main`
with all 5 GitHub Actions CI jobs passing). The repository (customer-to-agent
workflow, operational analytics, realtime notifications, route role matrix,
groundedness evaluation, prompt-injection quarantine, audit visibility, and
knowledge moderation) is implemented and verified locally and in hosted CI.
Deployment targets 100% free All-Render + Neon (`render.yaml` Blueprint);
see `docs/deployment.md`.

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

- Deployment target is 100% free **All-Render + Neon** (`render.yaml`): Render
  Static Site (frontend with `/api/*` → backend rewrite above `/*` →
  `/index.html`), Render free Docker Web Services (backend and AI service),
  Render free Key Value (Valkey, 25 MB, `noeviction`), and Neon Postgres/
  pgvector. Render free services cold-start, so do not add keep-alive pings;
  the AI retry paths tolerate a cold start.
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
- Non-breaking `npm audit fix` and SemVer-compatible `overrides` were applied
  to `backend` (`effect: ^3.22.6`) and `frontend` (`ws: ^8.23.1`) on
  `phase14-hardening`:
  - Backend dependencies: `found 0 vulnerabilities` (529 packages).
    `@prisma/client`, `@prisma/adapter-pg`, and `prisma` are aligned on `7.10.1`,
    and `vitest` / `@vitest/coverage-v8` are aligned on `4.1.12`.
  - Frontend dependencies: `found 0 vulnerabilities` (244 packages).
- Per-instance HTTP rate limiting (`backend/src/middleware/rateLimit.ts`) is
  enabled on `/api` (`RATE_LIMIT_API_MAX`, default 300/min, skipping `/health`
  and `/auth/*`), `/api/auth` (`RATE_LIMIT_AUTH_MAX`, default 30/min, skipping
  `/logout` and `/refresh`), `/api/auth/refresh` and `/api/auth/logout`
  (separate `auth-refresh` and `auth-logout` buckets, `RATE_LIMIT_REFRESH_MAX`,
  default 120/min), and per-user on `POST /api/conversations/:id/messages`
  (`RATE_LIMIT_CHAT_MAX`, default 30/min), with IPv6 `/64` prefix normalization,
  fail-closed behavior when the bucket table is full, `morgan` + warning logs
  for rejections, and `TRUST_PROXY` (defaults to `0` locally; required when
  `NODE_ENV=production` so startup fails fast if unset behind a reverse proxy).
  Disabled by default only when `NODE_ENV=test`. Global JSON payloads remain
  capped at `100kb`, with a `2.5mb` parser scoped exclusively to
  `POST /api/knowledge` (including trailing slash), and explicit `413`/`400`/
  exposed-`4xx` responses in `errorHandler.ts`.
- BullMQ ingestion uses 4 attempts with exponential backoff starting at 30s and
  bounded Redis retention (`removeOnComplete`: 24h / 1000 max; `removeOnFail`:
  7d / 1000 max). Node owns all `knowledge_documents.status` transitions
  (`PROCESSING` → `READY`/`FAILED`, guarded on `status IN ('PENDING',
  'PROCESSING')`); Python writes only `knowledge_chunks` and `embeddings`
  (strict Gate item 7 / `F-11` compliance). A Node-owned periodic
  reconciliation sweep (`startKnowledgeReconciliationSweep`, initial run 30s
  after boot then every 5 minutes with a 15-minute staleness threshold and
  `excludeIds` paging) conditionally marks stale unfinished documents `FAILED`
  and records a transactional `KNOWLEDGE_INGESTION_RECONCILED_FAILED` system
  audit when their BullMQ job was lost or terminated before updating the
  database.
- Topic classification uses the BullMQ-safe colon-free job ID
  `classify-<conversationId>` (fixed from `classify:<conversationId>`, which
  BullMQ v6 rejected with `Custom Id cannot contain :`) with the same bounded
  Redis retention (`removeOnComplete`: 24h / 1000 max; `removeOnFail`: 7d /
  1000 max).
- Refresh tokens are stored as SHA-256 hashes; rotation uses a conditional
  revoke so concurrent requests cannot rotate one token twice, with a 30-second
  grace window (`REFRESH_REUSE_GRACE_MS`) so concurrent multi-tab restores get
  `401` without revoking all sessions (reuse beyond 30s still revokes all user
  sessions). `POST /api/auth/refresh` and `POST /api/auth/logout` require an
  allowlisted `Origin` header (`403` otherwise). Frontend access tokens live in
  React memory only (zero `localStorage`/`sessionStorage`); page reloads
  rehydrate via single-flight `POST /api/auth/refresh` + `GET /api/users/me`
  using the first-party `httpOnly` refresh cookie (`sameSite: 'lax'`,
  `secure: true` in production via the Render Static Site `/api/*` rewrite),
  the login form stays disabled until session restore finishes, and `401`
  responses trigger a single-flight refresh + single retry (signing out cleanly
  if refresh fails).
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

- Backend unit + coverage: 23 test files / 188 Vitest tests pass (`78.98%`
  stmts, `67.92%` branch, `68.31%` funcs, `79.48%` lines), TypeScript build,
  `typecheck:seed`, and ESLint (0 errors, 0 warnings) pass on `main`.
- Backend integration: 2 test files / 29 DB-backed tests pass against isolated
  PostgreSQL (`localhost:5433`) with aligned Prisma `7.10.1`, including
  `knowledge ingestion stale reconciliation persistence`.
- AI service: 96 passed, 1 skipped (opt-in pgvector DB integration test) with
  `90.26%` combined coverage (>= 88% threshold); Ruff passes. Opt-in
  `tests/test_retrieval_integration.py` also passed (`1 passed`) separately
  against the isolated database with `EMBEDDINGS_PROVIDER=openai`.
- Frontend: TypeScript/Vite build and ESLint pass.
- Dependency audits: `0` vulnerabilities in both `backend` and `frontend`.
- E2E: all 41 Playwright tests passed (`41 passed`, 2 workers) against the
  isolated `docker-compose.e2e.yml` stack, verifying zero browser-storage token
  persistence, httpOnly refresh-cookie reload hydration, login-form gating
  during session restore, 401 single-flight refresh/retry + expiry sign-out,
  logout cookie clearing, and live Redis `classify-<conversationId>` jobs.
- Migration: no new schema migration in `phase14-hardening`; all 4 committed
  migrations applied cleanly to the isolated E2E PostgreSQL database under
  Prisma `7.10.1`.
- Known Phase 14 Acceptance Gate items remaining:
  - Item 18 (hosted deploy): `render.yaml` Blueprint and `docs/deployment.md`
    are ready for 100% free All-Render + Neon deployment; manual provisioning,
    production secrets, Render `TRUST_PROXY` hop count verification, live
    Safari/Chrome cookie verification, and live TLS checks remain to be run
    against your provider accounts.
- Remaining future work: hosted deployment secrets & verification, external
  tracing, durable cost aggregation (Phase 15), and distributed Redis-backed
  rate limiting if scaling horizontally across multiple backend replicas.
