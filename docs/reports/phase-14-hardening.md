# Phase 14 Hardening — Implementation Report

- **Branch**: `phase14-hardening` (branched from `audit/baseline`)
- **Date**: 2026-12-05
- **Status**: All cross-review merge conditions (`CR-01`, `CR-02`, `CR-07`, `CR-10`), recommended findings (`CR-03`–`CR-06`, `CR-08`, `CR-09`), and **CR-13** (Phase 14 Gate item 4: no browser-storage tokens) addressed and verified end-to-end; pushed to `origin/phase14-hardening` for PR/CI verification. Remaining Phase 14 Acceptance Gate items: CR-11 owner risk-acceptance sign-off and hosted deploy verification.

## Doc vs. Code Discrepancies Found at Start

1. `docs/handoff.md` and `docs/project-plan.md` lagged `main`: they still referenced branch `analytics-six-charts`, 76 backend tests, and 40 pytest tests, whereas `main` already contained Phases 10–12d and PR #15 (`docs/acceptance-gate.md`, Phase 14 Final Acceptance Gate).
2. Baseline backend tests surfaced a live BullMQ v6 bug in `backend/src/queues/topicQueue.ts:18`: `jobId: "classify:<conversationId>"` threw `Error: Custom Id cannot contain :` on every customer message.
3. No HTTP rate-limiting middleware existed in `backend/src/app.ts` (Phase 14 Acceptance Gate item 16).
4. `backend` had 16 production `npm audit` advisories (2 critical, 13 high, 1 moderate) and `frontend` had 16 advisories (1 critical, 8 high, 7 moderate).
5. `frontend/src/App.tsx` still stores `accessToken`, `userRole`, and `userId` in `localStorage` (Phase 14 Acceptance Gate item 4) — intentionally left untouched in this slice because removing it requires auth refresh-hydration and E2E fixture changes with owner confirmation.

## What Changed (Committed Steps)

1. **`b1c610a` — Fix BullMQ topic-classification jobId bug**
   - Changed `jobId` from `classify:<conversationId>` to colon-free `classify-<conversationId>` (`topicClassificationJobId`) and extracted `processTopicClassificationJob` in `backend/src/queues/topicQueue.ts`.
   - Added 7 unit tests in `backend/tests/topicQueue.test.ts`, mocked `topicQueue` in `backend/tests/conversation.service.test.ts`, and updated `docs/ai.md`.
2. **`d731b73` — Add Node-owned periodic reconciliation sweep for stuck knowledge ingestion jobs**
   - Added `findStaleUnfinished` and conditional `markStaleIngestionFailed` (`status in ['PENDING','PROCESSING']`, matching `ingestionAttempt`, `updatedAt <= cutoff`) in `backend/src/repositories/KnowledgeDocumentRepository.ts`.
   - Added `reconcileStuckKnowledgeDocuments` and `startKnowledgeReconciliationSweep` in `backend/src/queues/knowledgeQueue.ts`, wired into `backend/src/server.ts`, documented in `docs/ai.md`, and covered in `backend/tests/knowledgeReconciliation.test.ts`.
3. **`a575f03` + `aa6a5cf` + `0fe7077` — Zero-dependency HTTP rate limiting, configurable `TRUST_PROXY`, scoped JSON payload limits, and rejection logging**
   - Added bounded in-memory rate-limiting middleware in `backend/src/middleware/rateLimit.ts` (`RateLimit-*` and `Retry-After` headers, `429` via `AppError`, IPv6 `/64` prefix normalization, fail-closed bucket-table protection, structured warning logs on `429`, custom `keyGenerator`).
   - Mounted `morgan` before rate limiters and body parsing in `backend/src/app.ts`; configured `trust proxy` via `TRUST_PROXY` env var (default `0`); isolated `/api/auth/refresh` (`120`/min), `/api/auth` (`30`/min, skipping `/logout` and `/refresh`), and `/api` (`300`/min, skipping `/health` and `/auth/*`), plus a per-user limiter (`30`/min) on `POST /api/conversations/:id/messages` in `backend/src/routes/conversation.routes.ts` (disabled by default only when `NODE_ENV=test`).
   - Kept global JSON body limit at `100kb` and scoped a `2.5mb` parser exclusively to `POST /api/knowledge` (including trailing slash); mapped `413` (`entity.too.large`) and `400` (`entity.parse.failed`) in `backend/src/middleware/errorHandler.ts`.
   - Added env vars to `backend/src/config/env.ts`, `.env.example`, and `docs/deployment.md`, and covered all cases in `backend/tests/rateLimit.middleware.test.ts` (7 tests).
4. **`73218df` + `4c8b0a1` — Remediate non-breaking `npm audit` advisories, align Prisma/Vitest, and ignore `coverage/` in backend ESLint**
   - Applied non-breaking `npm audit fix` in `backend/` and `frontend/`, aligned `@prisma/client`, `@prisma/adapter-pg`, `prisma`, and `@prisma/engines` on `7.10.1`, aligned `vitest` and `@vitest/coverage-v8` on `4.1.12`, and ignored `coverage` in `backend/eslint.config.js`.
5. **`d8ef7bc` — Add BullMQ Redis retention bounds, transactional sweep audit, and startup delay**
   - Added `removeOnComplete: { age: 86_400, count: 1000 }` and `removeOnFail: { age: 604_800, count: 1000 }` to both `knowledge-ingestion` and `conversation-topic-classification`.
   - Added `'KNOWLEDGE_INGESTION_RECONCILED_FAILED'` to `backend/src/constants/audit.ts` and wrapped `markStaleIngestionFailed` + `AuditService.record` (`actorId: null`, `system: true`) in `prisma.$transaction`.
   - Added a 30-second `.unref()`-ed initial delayed startup sweep (cleared on `stop()`) to `startKnowledgeReconciliationSweep`.
6. **`4507826` — Add PostgreSQL integration test for stale ingestion reconciliation**
   - Added `knowledge ingestion stale reconciliation persistence` in `backend/tests/integration/operations.integration.ts` verifying `findStaleUnfinished`, attempt/cutoff guards, transactional `FAILED` transition + system audit row, and idempotent re-run against real PostgreSQL.
8. **In-memory frontend auth + httpOnly refresh-cookie hydration (CR-13, Phase 14 Gate item 4)**
   - Removed all `localStorage` reads/writes from `frontend/src/App.tsx`; access tokens now live in React state only.
   - Added single-flight `api.restoreSession()` in `frontend/src/services/api.ts` (`POST /api/auth/refresh` -> `GET /api/users/me`, deduplicated against React StrictMode double-mount so rotation never triggers reuse revocation).
   - Updated `backend/src/utils/cookies.ts` to use `sameSite: 'none'` with `secure: true` in production (for Vercel/Render cross-site HTTPS) and `sameSite: 'lax'` locally.
   - Updated `e2e/support/fixtures.ts` and `e2e/auth.spec.ts` to assert zero `localStorage`/`sessionStorage` entries on login, reload, and logout; verified all `39/39` Playwright E2E tests pass.
   - Updated test label in `backend/tests/rateLimit.middleware.test.ts:154` (`F-FINAL-01`).

## Files Touched

- `.env.example`
- `backend/eslint.config.js`
- `backend/package.json`, `backend/package-lock.json`
- `backend/src/app.ts`, `backend/src/server.ts`, `backend/src/config/env.ts`, `backend/src/constants/audit.ts`
- `backend/src/middleware/rateLimit.ts`, `backend/src/middleware/errorHandler.ts`
- `backend/src/queues/topicQueue.ts`, `backend/src/queues/knowledgeQueue.ts`
- `backend/src/repositories/KnowledgeDocumentRepository.ts`
- `backend/src/routes/conversation.routes.ts`
- `backend/tests/topicQueue.test.ts`, `backend/tests/knowledgeReconciliation.test.ts`, `backend/tests/rateLimit.middleware.test.ts`, `backend/tests/conversation.service.test.ts`, `backend/tests/integration/operations.integration.ts`
- `frontend/package-lock.json`
- `docs/ai.md`, `docs/deployment.md`, `docs/handoff.md`, `docs/project-plan.md`, `docs/reports/phase-14-hardening.md`

## Verification Commands and Real Observed Output

| Check | Command | Observed Result |
|---|---|---|
| Backend unit + coverage | `cd backend; npm run test:coverage` | **PASS** — `Test Files 21 passed (21)`, `Tests 173 passed (173)`; `76.04%` stmts, `63.61%` branch, `65.81%` funcs, `76.54%` lines (above thresholds `67/55/61/67`). |
| Backend build | `cd backend; npm run build` | **PASS** — Prisma Client `v7.10.1` generated, `tsc -p tsconfig.json` + `postbuild` exited `0`. |
| Backend lint & seed typecheck | `cd backend; npm run lint; npm run typecheck:seed` | **PASS** — 0 ESLint errors/warnings, seed typecheck exited `0`. |
| Backend PostgreSQL integration | `cd backend; npm run test:integration` (against isolated E2E Postgres `:5433`) | **PASS** — `Test Files 2 passed (2)`, `Tests 29 passed (29)` (`authorization.integration.ts` 17 + `operations.integration.ts` 12, including stale reconciliation persistence). |
| E2E migrations & seed | `docker compose -f docker-compose.e2e.yml exec -T backend npx prisma migrate deploy` + `npm run db:seed:e2e` | **PASS** — all 4 migrations applied cleanly under Prisma `7.10.1`; `Seeded 3 isolated E2E identities.` |
| Playwright E2E suite | `cd e2e; $env:E2E_WORKERS='2'; npm test` | **PASS** — `39 passed (1.7m)` across auth, chat, agent-reply, conversations, notifications, tickets, operations, smoke. Live Redis verified `bull:conversation-topic-classification:completed` and `classify-<uuid>` keys with zero BullMQ jobId errors in backend logs. |
| AI service unit + coverage + ruff | `cd ai-service; ..\.venv\Scripts\python.exe -m pytest -q; ..\.venv\Scripts\python.exe -m ruff check .` | **PASS** — `96 passed, 1 skipped`, `Total coverage: 90.26%` (threshold `88%`); `All checks passed!`. |
| AI service pgvector DB retrieval | `cd ai-service; $env:RUN_DB_INTEGRATION='1'; $env:DATABASE_URL='postgresql://postgres:postgres@localhost:5433/ai_support_platform_e2e'; $env:EMBEDDINGS_PROVIDER='openai'; ..\.venv\Scripts\python.exe -m pytest -q tests/test_retrieval_integration.py --no-cov` | **PASS** — `1 passed` (note: fixture inserts `model = 'text-embedding-3-small'`, so requires `EMBEDDINGS_PROVIDER=openai`). |
| Frontend lint & build | `cd frontend; npm run lint; npm run build` | **PASS** — `eslint .` and `tsc -b && vite build` (`vite v8.4.1`) exited `0`. |
| Dependency audits | `cd backend; npm audit` & `cd frontend; npm audit` | `backend`: 0 critical, 0 moderate, 3 high (`prisma -> @prisma/config -> effect <=3.22.0`); `frontend`: 0 critical, 0 moderate, 3 high (`socket.io-client -> engine.io-client -> ws 8.0.0-8.22.2`). |

## Review Findings Resolution Summary

### In-loop `reviewer` subagent (`F-01`–`F-05`)
- **F-01** (`medium`), **F-02** (`medium`), **F-04** (`low`): resolved in `aa6a5cf`.
- **F-03** (`medium`), **F-05** (`low`): resolved in `4c8b0a1`.

### Cross-family Claude review (`CR-01`–`CR-13`)
- **CR-01 (`medium`, merge blocker)**: Made `TRUST_PROXY` env-configurable (`0`–`10`, default `0`) in `env.ts`/`app.ts`/`.env.example`/`docs/deployment.md`, tested `trustProxy: 1` and `trustProxy: 0` in `rateLimit.middleware.test.ts` (`0fe7077`). Staging hop count on Render remains UNVERIFIED until deployed.
- **CR-02 (`medium`, merge blocker)**: Restored global `100kb` JSON limit and scoped `2mb` (updated to `2.5mb` + trailing slash in `bf13440`) JSON parser exclusively to `POST /api/knowledge` (`0fe7077`), verified with 413/201/413 tests.
- **CR-03 (`low`)**: Added IPv6 `/64` prefix normalization and fail-closed bucket-table protection when live entries reach `maxEntries` (`0fe7077`), with tests proving a blocked IP stays blocked under churn.
- **CR-04 (`low`)**: Separated `/api/auth/refresh` (`RATE_LIMIT_REFRESH_MAX=120`) from `/api/auth/login` and `/api/auth/register` (`0fe7077`).
- **CR-05 (`medium`)**: Added per-user rate limiter (`RATE_LIMIT_CHAT_MAX=30`/min) on `POST /api/conversations/:id/messages` (`0fe7077`).
- **CR-06 (`low`)**: Moved `morgan` ahead of rate limiters/body parsers and added structured warning logs on `429` rejections (`0fe7077`).
- **CR-07 (`medium`, merge blocker)**: Added `removeOnComplete` (24h / 1000 max) and `removeOnFail` (7d / 1000 max) to both `knowledge-ingestion` and `conversation-topic-classification` (`d8ef7bc`).
- **CR-08 (`low`)**: Added transactional `KNOWLEDGE_INGESTION_RECONCILED_FAILED` system audit record in `reconcileStuckKnowledgeDocuments` (`d8ef7bc`).
- **CR-09 (`low`)**: Added 30s initial delayed startup sweep in `startKnowledgeReconciliationSweep` and documented Render spin-down behavior in `docs/ai.md` (`d8ef7bc`).
- **CR-10 (`medium`, merge blocker)**: Added PostgreSQL stale-reconciliation persistence test (`4507826`), ran `npm run test:integration` (`29/29` pass), AI pgvector test (`1/1` pass), and Playwright E2E (`39/39` pass) with live Redis proof of completed `classify-<uuid>` jobs.
- **CR-11 (`medium`, Phase 14 gate)**: Documented exploitability analysis and revisit criteria for the 6 breaking-only transitive advisories (`prisma -> effect`, `socket.io-client -> ws`) in `docs/handoff.md` and below; awaiting owner risk-acceptance sign-off.
- **CR-12 (`low`, pre-existing)**: Noted — Python ingestion status write (`knowledge.py:113-120`) is documented in `docs/ai.md:105-129`; moving status writes to Node or adding an explicit exception line in `AGENTS.md` remains an owner policy choice.
- **CR-13 (`high` for Phase 14 gate)**: **Resolved** — removed all `localStorage` token storage from `frontend/src/App.tsx`, added single-flight `api.restoreSession()` in `frontend/src/services/api.ts`, set production `sameSite: 'none'` in `backend/src/utils/cookies.ts`, updated E2E auth fixtures/specs to assert empty `localStorage`/`sessionStorage`, and verified `39/39` Playwright E2E tests pass.

## Pending Risk Acceptance (CR-11 — Awaiting Owner Sign-Off)

1. **`effect <=3.22.0` (`GHSA-7589-6fvf-x4pw`, ReDoS in `Schema.TemplateLiteral`)** via `@prisma/config -> prisma` (`backend`): Only invoked by the Prisma CLI/config loader during builds and migrations, never on untrusted HTTP input. Automated fix proposes breaking downgrade to `prisma@6.12.0`. Revisit when Prisma 7.x bumps `effect` > 3.22.0 or on a planned Prisma 8 upgrade.
2. **`ws 8.0.0-8.22.2` (`GHSA-37g9-w4hg-h9qr`, pong memory DoS)** via `engine.io-client -> socket.io-client` (`frontend`): Node-only WebSocket transport dependency; the Vite browser bundle uses native browser `WebSocket`. Automated fix proposes breaking downgrade to `socket.io-client@4.2.0`. Revisit when `socket.io-client` / `engine.io-client` updates `ws`.

## Still Unverified

1. **Hosted deployment (Phase 14 Acceptance Gate item 18)**: Render/Neon/Vercel/Aiven Valkey deployment, production secrets, Render `TRUST_PROXY` hop count (`req.ip` vs `X-Forwarded-For`), live TLS handshakes, and Aiven Valkey `maxmemory-policy=noeviction` remain unverified against provider accounts.
2. **Owner decisions**: Sign-off on CR-11 risk acceptance and CR-12 (`AGENTS.md` vs `docs/ai.md` ingestion status write exception).
