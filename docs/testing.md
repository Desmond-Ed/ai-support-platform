# Testing and coverage

This document records the Phase 12a coverage baseline, the commands used to
produce it, the thresholds enforced in CI, and the one currently skipped AI
test.

## Commands

Backend (Vitest + V8 coverage):

```powershell
cd backend
npm run test:coverage
npm run typecheck:seed
```

AI service (pytest + coverage.py, branch coverage enabled):

```powershell
cd ai-service
python -m pytest -q
```

`pytest.ini` adds the coverage options and the failure threshold, so the plain
pytest command above is the same command CI runs.

## Baseline measured 2026-11-30

Backend (Vitest V8, `backend/coverage/coverage-summary.json`):

| Metric     | Covered / total | Baseline | Threshold |
| ---------- | --------------- | -------- | --------- |
| Lines      | 385 / 567       | 67.90%   | 67%       |
| Statements | 395 / 585       | 67.52%   | 67%       |
| Branches   | 206 / 369       | 55.82%   | 55%       |
| Functions  | 97 / 158        | 61.39%   | 61%       |

AI service (coverage.py with `--cov-branch`,
`ai-service/coverage.json`):

| Metric     | Covered / total | Baseline | Threshold |
| ---------- | --------------- | -------- | --------- |
| Lines / statements | 401 / 434 | 92.40% | 88% (combined) |
| Branches   | 92 / 120        | 76.67%   | 88% (combined) |
| Combined   | -               | 88.99%   | 88%       |
| Functions  | n/a             | n/a      | n/a       |

`coverage.py` (the engine behind pytest-cov) reports statements, lines, and
branches; it does not produce a function-level metric. The AI service therefore
has no function baseline to record or enforce. Its single enforced number is
the combined coverage percentage that `--cov-fail-under` compares against.

## Skipped AI test

`tests/test_retrieval_integration.py::test_retrieval_only_returns_ready_and_approved_documents`
is skipped. It is an opt-in pgvector integration test that inserts real
`users`, `knowledge_documents`, `knowledge_chunks`, and `embeddings` rows and
requires a live Postgres database with the pgvector extension. It stays skipped
unless `RUN_DB_INTEGRATION=1` and `DATABASE_URL` are both set, because the
normal unit-test job must run without external services:

```python
pytestmark = pytest.mark.skipif(
    not RUN_INTEGRATION,
    reason="Set RUN_DB_INTEGRATION=1 and DATABASE_URL to run the pgvector integration test.",
)
```

## CI enforcement

- Backend unit tests run as `npm run test:coverage`; the `thresholds` block in
  `backend/vitest.config.ts` fails the job if lines, branches, functions, or
  statements drop below the numbers above.
- `npm run typecheck:seed` runs `tsc -p tsconfig.seed.json` with `noEmit`, so
  `prisma/seed.ts`, `prisma/seed.e2e.ts`, and the generated Prisma client are
  type-checked in CI even though the regular backend `tsconfig.json` only
  includes `src`.
- The AI service job runs `python -m pytest -q`; `pytest.ini` enables
  coverage, branch coverage, and `--cov-fail-under=88`, so a regression fails
  the job.
