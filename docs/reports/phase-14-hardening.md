# Phase 14 Hardening — Implementation Report

- **Branch**: `phase14-hardening` (branched from `audit/baseline`)
- **Date**: 2026-12-04
- **Status**: Pending cross-family review (`/cross-review`) and DB/E2E verification before merge

## Doc vs. Code Discrepancies Found at Start

1. `docs/handoff.md` and `docs/project-plan.md` lagged `main`: they still referenced branch `analytics-six-charts`, 76 backend tests, and 40 pytest tests, whereas `main` already contained Phases 10–12d and PR #15 (`docs/acceptance-gate.md`, Phase 14 Final Acceptance Gate).
2. Baseline backend tests surfaced a live BullMQ v6 bug in `backend/src/queues/topicQueue.ts:18`: `jobId: "classify:<conversationId>"` threw `Error: Custom Id cannot contain :` on every customer message.
3. No HTTP rate-limiting middleware existed in `backend/src/app.ts` (Phase 14 Acceptance Gate item 16).
4. `backend` had 16 production `npm audit` advisories (2 critical, 13 high, 1 moderate) and `frontend` had 16 advisories (1 critical, 8 high, 7 moderate).
5. `frontend/src/App.tsx` still stores `accessToken`, `userRole`, and `userId` in `localStorage` (Phase 14 Acceptance Gate item 4) — intentionally left untouched in this pass because removing it requires auth refresh-hydration and E2E fixture changes with owner confirmation.

## What Changed (Committed Steps)

1. **`b1c610a` — Fix BullMQ topic-classification jobId bug**
   - Changed `jobId` from `classify:<conversationId>` to colon-free `classify-<conversationId>` (`topicClassificationJobId`) and extracted `processTopicClassificationJob` in `backend/src/queues/topicQueue.ts`.
   - Added 7 unit tests in `backend/tests/topicQueue.test.ts`, mocked `topicQueue` in `backend/tests/conversation.service.test.ts`, and updated `docs/ai.md`.
2. **`d731b73` — Add Node-owned periodic reconciliation sweep for stuck knowledge ingestion jobs**
   - Added `findStaleUnfinished` and conditional `markStaleIngestionFailed` (`status in ['PENDING','PROCESSING']`, matching `ingestionAttempt`, `updatedAt <= cutoff`) in `backend/src/repositories/KnowledgeDocumentRepository.ts`.
   - Added `reconcileStuckKnowledgeDocuments` and `startKnowledgeReconciliationSweep` (5-minute interval, 15-minute staleness threshold, `.unref()` timer with shutdown cleanup) in `backend/src/queues/knowledgeQueue.ts`, wired into `backend/src/server.ts`, documented in `docs/ai.md`, and covered with 5 unit tests in `backend/tests/knowledgeReconciliation.test.ts`.
3. **`a575f03` + `aa6a5cf` — Add zero-dependency per-instance API rate limiting and JSON payload limits**
   - Added bounded in-memory rate-limiting middleware in `backend/src/middleware/rateLimit.ts` (`RateLimit-*` and `Retry-After` headers, `429` via `AppError`, expired/oldest bucket eviction).
   - Mounted `/api/auth` (default `30`/min, skipping `/logout`) and `/api` (default `300`/min, skipping `/health` and `/auth/*`) in `backend/src/app.ts` after `helmet`/`cors` and before `express.json({ limit: '1mb' })`, with `trust proxy = 1` in production and disabled by default only when `NODE_ENV=test`.
   - Added explicit `413` (`entity.too.large`) and `400` (`entity.parse.failed`) mapping in `backend/src/middleware/errorHandler.ts`, added env vars to `backend/src/config/env.ts`, `.env.example`, and `docs/deployment.md`, and added unit/HTTP tests in `backend/tests/rateLimit.middleware.test.ts`.
4. **`73218df` + `4c8b0a1` — Remediate non-breaking `npm audit` advisories, align Prisma/Vitest, and ignore `coverage/` in backend ESLint**
   - Ran non-breaking `npm audit fix` in `backend/` and `frontend/`, aligned `@prisma/client`, `@prisma/adapter-pg`, `prisma`, and `@prisma/engines` on `7.10.1`, aligned `vitest` and `@vitest/coverage-v8` on `4.1.12`, and added `'coverage'` to `backend/eslint.config.js` ignores.
5. **`151012e` + `f5b848a` — Align living documentation**
   - Updated `docs/handoff.md`, `docs/project-plan.md`, `docs/ai.md`, and `docs/deployment.md` to reflect actual branch state, test counts, rate limiting, reconciliation sweep, and open items.

## Files Touched

- `.env.example`
- `backend/eslint.config.js`
- `backend/package.json`, `backend/package-lock.json`
- `backend/src/app.ts`, `backend/src/server.ts`, `backend/src/config/env.ts`
- `backend/src/middleware/rateLimit.ts`, `backend/src/middleware/errorHandler.ts`
- `backend/src/queues/topicQueue.ts`, `backend/src/queues/knowledgeQueue.ts`
- `backend/src/repositories/KnowledgeDocumentRepository.ts`
- `backend/tests/topicQueue.test.ts`, `backend/tests/knowledgeReconciliation.test.ts`, `backend/tests/rateLimit.middleware.test.ts`, `backend/tests/conversation.service.test.ts`
- `frontend/package-lock.json`
- `docs/ai.md`, `docs/deployment.md`, `docs/handoff.md`, `docs/project-plan.md`, `docs/reports/phase-14-hardening.md`

## Verification Commands and Observed Output

| Check | Command | Observed Result |
|---|---|---|
| Backend unit + coverage | `cd backend; npm run test:coverage` | **PASS** — `Test Files 21 passed (21)`, `Tests 168 passed (168)`; `74.69%` stmts, `61.49%` branch, `64.89%` funcs, `74.93%` lines (all above thresholds `67/55/61/67`). |
| Backend build | `cd backend; npm run build` | **PASS** — Prisma Client `v7.10.1` generated, `tsc -p tsconfig.json` + `postbuild` exited `0`. |
| Backend lint | `cd backend; npm run lint` | **PASS** — `eslint .` exited `0` (0 errors, 0 warnings). |
| Backend seed typecheck | `cd backend; npm run typecheck:seed` | **PASS** — `tsc -p tsconfig.seed.json` exited `0`. |
| Backend dependency audit | `cd backend; npm audit` | 0 critical, 0 moderate, 3 high (all transitive `effect <=3.22.0 -> @prisma/config -> prisma`, breaking fix only: `prisma@6.12.0`). |
| Frontend lint & build | `cd frontend; npm run lint; npm run build` | **PASS** — `eslint .` and `tsc -b && vite build` (`vite v8.4.1`) exited `0`. |
| Frontend dependency audit | `cd frontend; npm audit` | 0 critical, 0 moderate, 3 high (all transitive `ws 8.0.0-8.22.2 -> engine.io-client -> socket.io-client`, breaking fix only: `socket.io-client@4.2.0`; `ws` is Node-only). |
| AI service tests & lint | `cd ai-service; ..\.venv\Scripts\python.exe -m pytest -q; ..\.venv\Scripts\python.exe -m ruff check .` | **PASS** — `96 passed, 1 skipped`, `Total coverage: 90.26%` (threshold `88%`); `All checks passed!`. |

## Independent In-Loop Reviewer Verdict & Resolution

The read-only `reviewer` subagent inspected `git diff audit/baseline..HEAD` and returned **APPROVED WITH CONDITIONS**, raising 5 findings:

- **F-01 (`medium`, `backend/src/app.ts`)**: `/api` limiter did not skip `/auth/*`, causing `/api/auth/logout` to hit `429` after `/api` exhaustion and overwriting `/api/auth` `RateLimit-*` headers. **Resolved** in `aa6a5cf` with tests in `backend/tests/rateLimit.middleware.test.ts`.
- **F-02 (`medium`, `backend/src/app.ts`)**: `express.json({ limit: '1mb' })` ran before rate limiters. **Resolved** in `aa6a5cf` by mounting rate limiters ahead of `compression`/`express.json` and adding a test asserting `429` before body parsing.
- **F-03 (`medium`, `backend/package.json`)**: `prisma@7.10.1` skewed ahead of `@prisma/client@7.9.1` and `@prisma/adapter-pg@7.9.1`. **Resolved** in `4c8b0a1` by aligning all Prisma packages to `7.10.1`.
- **F-04 (`low`, `docs/deployment.md`)**: New backend env vars were omitted from the deployment table. **Resolved** in `aa6a5cf`.
- **F-05 (`low`, `backend/package.json`)**: Exact pin on `@vitest/coverage-v8@4.1.10` blocked patch fix for `@vitest/mocker`. **Resolved** in `4c8b0a1` by aligning `vitest` and `@vitest/coverage-v8` to `^4.1.12`.

## Unverified / Open Items

1. **UNVERIFIED — Backend DB integration tests on `phase14-hardening`**: `cd backend; npm run test:integration` against isolated PostgreSQL (`localhost:5433`) has not been run yet on this branch (needed to verify aligned Prisma `7.10.1` + `@prisma/adapter-pg` and `findStaleUnfinished` / `markStaleIngestionFailed` against live PostgreSQL).
2. **UNVERIFIED — Playwright E2E suite on `phase14-hardening`**: `cd e2e; npm run test:ci` against `docker-compose.e2e.yml` has not been run yet on this branch (needed to verify real BullMQ v6 + Redis accepting `classify-<conversationId>` end-to-end).
3. **UNVERIFIED — AI service opt-in pgvector integration test**: `tests/test_retrieval_integration.py` remains skipped unless `RUN_DB_INTEGRATION=1` and `DATABASE_URL` are set.
4. **OPEN — Phase 14 Acceptance Gate item 4 (`localStorage` token storage)**: `frontend/src/App.tsx` still persists `accessToken` in `localStorage` (and `e2e/support/fixtures.ts` asserts it). Requires owner confirmation before modifying auth refresh hydration and E2E fixtures.
5. **OPEN — Breaking-only transitive advisories**: Backend `prisma -> @prisma/config -> effect` (3 high) and frontend `socket.io-client -> engine.io-client -> ws` (3 high) have no non-breaking automated fix (`npm audit fix --force` proposes breaking downgrades).
6. **UNVERIFIED — Hosted deployment**: Render/Neon/Vercel/Aiven Valkey deployment, production secrets, live TLS handshakes, and Aiven Valkey `maxmemory-policy=noeviction` remain unverified against provider accounts.
7. **UNVERIFIED — Cross-family review**: Run `/cross-review` in a fresh conversation with a Claude model before marking this phase approved or merging to `main`.
