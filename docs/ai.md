# Node ↔ Python Service Boundary — Decision Log

Purpose: this is interview material. Every time the Node↔AI-service boundary
gets a new call site, the decision (sync vs queued, failure mode, scaling
story) gets recorded here *when it's built*, not reconstructed after the
fact.

## Standing principles (apply to every decision below)

1. **Ownership**: Node owns application state (users/tickets/conversations/
   auth). Python owns AI processing only (embeddings/retrieval/LLM/eval).
   The AI service is treated as an untrusted, replaceable dependency from
   Node's point of view — Node never assumes it's up.
2. **Sync vs queued** is decided per call site by one question: *is a human
   actively waiting on this specific response right now?*
   - Yes → synchronous HTTP call from Node to the AI service, with a
     timeout and a defined degraded-mode response.
   - No → BullMQ job. Node enqueues, returns immediately, and the AI
     service (or a worker) processes it out-of-band.
3. **Independent scaling**: Node and Python are deployed as separate
   Render services with separate resource limits, so a CPU-heavy
   embedding batch job doesn't starve the request-handling Node process,
   and vice versa. Each can be scaled by replica count independently.

## Data ownership across the service boundary

Node owns users, tickets, conversations, auth, knowledge-document lifecycle
(including all `KnowledgeDocument.status`/`errorMessage` transitions),
moderation, retry state, and audit logs. Python owns AI processing and the
derived `knowledge_chunks` and `embeddings` tables and writes them directly
through SQL; sending thousands of vector values over HTTP would be wasteful.
Python reads `knowledge_documents.content` read-only and must not write
document status, moderation state, ingestion attempts, retry state, tickets,
notifications, or audit rows.

The trade-off is that two services share one database, and Python's raw SQL
must track Prisma's column names, while application-state writes remain
strictly Node-owned.

## Chat provider configuration

- `LLM_PROVIDER=gemini` uses `GEMINI_API_KEY` and `GEMINI_CHAT_MODEL`
  (`gemini-3.5-flash-lite` by default). This is the selected chat provider for
  the next deployment; the deployed service still needs its environment
  configured to use it.
- `GEMINI_JUDGE_MODEL` is evaluation-only and defaults to
  `gemini-3.1-flash-lite`. Live scoring verifies it differs from the answer
  model before making calls; production `/api/chat` does not use this setting.
- `LLM_PROVIDER=openai` uses `OPENAI_API_KEY` and the existing `gpt-4o-mini`
  default. `OPENAI_BASE_URL` remains available for deterministic test fixtures.
- `LLM_PROVIDER=deepseek` uses `DEEPSEEK_API_KEY`, `DEEPSEEK_BASE_URL`
  (`https://api.deepseek.com`), and `DEEPSEEK_MODEL` (`deepseek-flash`).
  The client uses the configured base URL as-is; it does not append `/v1`.
- `LLM_PROVIDER=openai-compatible` uses `LLM_BASE_URL`, `LLM_API_KEY`, and
  `LLM_MODEL`. NVIDIA Build is the documented example:
  `https://integrate.api.nvidia.com/v1` and
  `deepseek-ai/deepseek-v4.1-flash` (checked 2026-10-28).
- Embeddings are independent of the chat provider. `EMBEDDINGS_PROVIDER`
  selects Gemini (`gemini-embedding-001`, default) or OpenAI
  (`text-embedding-3-small`). Both are validated at 1536 dimensions. Gemini
  uses `RETRIEVAL_DOCUMENT` for ingestion, `RETRIEVAL_QUERY` for retrieval,
  `output_dimensionality=1536`, and L2 normalization for truncated vectors.
  Never mix vectors from different embedding providers/models in one database.
- Chat retries 429 and transient 5xx/529 provider responses; embeddings retry
  429. Both use three attempts (two retries) with exponential backoff. If the
  provider is still unavailable, `/api/chat` returns a clean `503` with a
  retry-later message instead of a raw provider error; ingestion leaves the
  document eligible for the BullMQ retry.

## AI handoff real-time delivery

When the AI marks a conversation for escalation, or when the AI service is
unavailable and Node creates a degraded escalation, Node's conversation
service persists a ticket and `TICKET_CREATED`/`AI_HANDOFF` notifications.
The notification service writes the database row first, then emits the existing
`notification` Socket.IO event. The socket layer also emits `ticket_updated`
for the new ticket. Node never waits for socket delivery to complete an
application write.

If Redis/Valkey or Socket.IO is unavailable, Node keeps the notification rows
and ticket state in PostgreSQL. Clients receive missed notifications through
`GET /api/notifications` after reconnecting. Socket.IO redis-adapter failure
does not roll back database writes or AI escalation; real-time delivery is
restored when the socket/Redis connection recovers.
- `/api/ready` verifies the database, pgvector extension, LLM configuration, and
  embeddings configuration without making provider calls. `/api/health` remains
  dependency-free.

## Phase 1 — Health check (sync)

- **Call**: none yet between services; each exposes its own `/api/health`
  independently. This is intentional — health checks should never depend
  on a downstream service being healthy, or a single outage cascades into
  every service reporting unhealthy.
- **Down/slow behavior**: N/A yet — no cross-service call exists.
- **Scaling**: each service's Dockerfile/compose entry is independent
  (separate build context, separate container, separate port). Nothing
  to reconcile yet.
- **Readiness**: the AI service also exposes `/api/ready`, which checks the
  database connection, pgvector extension, and required LLM/embeddings
  configuration without provider calls. It is separate from `/api/health` so
  liveness never depends on Neon being awake. Render health checks use
  `/api/health`; `/api/ready` is for deploy verification and operational
  diagnostics.

## Phase 2 — Knowledge-base write ownership (established, not yet exercised)

- **Decision**: Node/Prisma is the sole writer for all core application
  state models. `KnowledgeDocument`, `KnowledgeChunk`, and `Embedding`
  are the one deliberate exception — Node creates the initial
  `KnowledgeDocument` row (`status = PENDING`) and enqueues a BullMQ
  ingestion job, then the Python worker connects to the same Postgres
  database *directly* (via psycopg, since Prisma Client is TS-only) to
  write chunks, embeddings, and flip the document to `READY`/`FAILED`.
- **Why this doesn't violate the ownership rule**: the rule as written
  scopes "application state" specifically to users, tickets,
  conversations, authentication, and permissions. Knowledge/embedding
  data isn't in that list, and the spec's own §12 ingestion workflow
  explicitly has the Python worker "store chunks + vectors" itself. Node
  still fully owns the document's lifecycle status transition trigger
  (nothing gets ingested unless Node created the row and queued the
  job) — Python can't originate new documents on its own.
- **Down/slow behavior**: not yet applicable — no live call exists until
  Phase 7 builds the actual ingestion worker. Flagging now so it's not
  forgotten: if the Python worker crashes mid-ingestion, the
  `KnowledgeDocument` row is left at `PROCESSING` indefinitely unless
  Phase 7 adds either a timeout/reconciliation job or a try/catch that
  writes `FAILED` + `errorMessage` on the way out. This was resolved in the
  deployment-hardening pass: automatic BullMQ retries, final-attempt `FAILED`
  writes, and worker-side reconciliation cover the abandoned row.
- **Scaling**: unaffected by this decision — Python's direct Postgres
  connection is a separate concern from the Node↔Python HTTP boundary,
  and doesn't change either service's independent scaling story.
- **Phase 14 strict boundary update (Option A, Gate item 7 / `F-11`)**:
  `knowledge_documents.status` writes were moved completely into the Node
  BullMQ worker (`processKnowledgeIngestionJob` in
  `backend/src/queues/knowledgeQueue.ts`). Python (`POST /api/knowledge/ingest`)
  now reads `knowledge_documents.content` read-only, writes only AI-owned
  `knowledge_chunks` and `embeddings`, and returns `{ status: "READY",
  documentId, chunkCount }` (or HTTP 5xx on failure). Node conditionally
  transitions `knowledge_documents.status` (`PROCESSING` → `READY` / `FAILED`)
  guarded on `status IN ('PENDING', 'PROCESSING')`, eliminating the `F-11`
  late-write race and bringing Python into strict Gate item 7 compliance.

## Phase 2 — pgvector storage (established, not yet exercised)

- **Decision**: `Embedding` is its own table (not a vector column inline
  on `KnowledgeChunk`), storing `vector(1536)` via Prisma's
  `Unsupported(...)` escape hatch, keyed 1:1 to a chunk for now.
- **Why separate from KnowledgeChunk**: allows re-embedding a chunk with
  a different model/dimension count without touching chunk content, and
  leaves room for multiple embedding versions to coexist during a future
  model migration (test a new embedding model against production data
  before cutover) — a `chunkId @unique` constraint can be loosened to a
  plain foreign key later if that's ever needed, without a content
  migration.
- **Trade-off being accepted now**: an extra join for every retrieval
  query, versus the flexibility above. Revisit if Phase 7's retrieval
  latency numbers make that join a real cost.

## Moderation publication invariant and retry

- Retrieval joins `knowledge_chunks`, `knowledge_documents`, and `embeddings`
  and filters with `kd.status = 'READY' AND kd."moderationStatus" = 'APPROVED'`.
  Node enforces that approval is only possible after ingestion is `READY`.
- Reject and archive immediately remove a document from retrieval because the
  filter is evaluated at query time. Restore returns a document to review and
  does not publish it.
- Ingestion status (`PROCESSING`, `READY`, and `FAILED` + `errorMessage`) is
  persisted exclusively by Node's BullMQ worker (`processKnowledgeIngestionJob`),
  guarded on `status IN ('PENDING', 'PROCESSING')`. Node owns retry: it
  validates the current state, checks the BullMQ job, claims
  `FAILED -> PENDING`, increments `ingestionAttempt`, and enqueues
  `knowledge-document-<id>-retry-<attempt>`.
- If retry enqueueing fails, Node restores `FAILED` and records
  `KNOWLEDGE_INGESTION_RETRY_ENQUEUE_FAILED`. BullMQ owns the automatic retry:
  four attempts with exponential backoff starting at 30 seconds. Each HTTP
  attempt has a 30-second timeout, which tolerates a Render free-service cold
  start without leaving the document stuck.
- Node transitions the document to `PROCESSING` before calling Python, marks it
  `READY` on HTTP 200, and marks it `FAILED` only on the final attempt (earlier
  failures leave the document eligible for the next BullMQ retry). Automatic
  retries reuse the deterministic job ID, so they cannot double-create chunks
  concurrently. Manual retry remains Node-owned and still requires the document
  to be `FAILED`.
- A Node-owned periodic reconciliation sweep (`startKnowledgeReconciliationSweep`,
  initial run 30 seconds after startup then every 5 minutes with a 15-minute
  staleness threshold) inspects unfinished `PENDING`/`PROCESSING` documents,
  preserves rows whose BullMQ job is still active/waiting/delayed, and
  conditionally marks rows `FAILED` (matching `ingestionAttempt` and
  `updatedAt <= cutoff`) while recording a transactional
  `KNOWLEDGE_INGESTION_RECONCILED_FAILED` system audit row when the job was
  lost or terminated before updating the database. Running once shortly after
  startup ensures Render free-tier instances still reconcile stale rows when
  waking from spin-down rather than waiting a full 5-minute interval. Both
  `knowledge-ingestion` and `conversation-topic-classification` BullMQ queues
  configure bounded Redis job retention (`removeOnComplete`: 24h / 1000 max;
  `removeOnFail`: 7d / 1000 max) so flat-rate Valkey on `noeviction` does not
  accumulate job keys indefinitely.

## Handoff and degraded behavior

- **Why `/api/chat` is synchronous**: the customer is actively waiting for a
  reply while the message is being typed. The chat request is therefore a real
  user-facing synchronous boundary, with a hard timeout and a clear degraded-mode
  fallback.
- **What the customer sees when the AI is down or slow**: Node does not expose a
  raw 500. Instead, it persists the customer's message, creates a system message
  explaining that the AI service is temporarily unavailable, and returns a graceful
  degraded response while the conversation is escalated.
- **What gets persisted when the AI service is down or slow**: the customer's
  message is always saved; if the AI call fails or times out after 15 seconds,
  Node records a system-level follow-up message, marks the conversation `ESCALATED`,
  creates a single ticket for that conversation if none is open, and sends an
  `AI_HANDOFF` notification to the customer and available agents.
- **When handoff triggers**: handoff occurs when the AI service returns a positive
  `should_escalate` signal, or when the Node-side 15s timeout/degraded path fires.
- **Why handoff is Node-owned state**: Node owns the conversation, ticket, message,
  and notification tables. The AI service is treated as an untrusted dependency;
  it can recommend escalation, but the actual state transition and persistence all
  happen in Node so the platform stays consistent even if the upstream AI service
  is slow or unavailable.
- **Phase 6 (Python AI service exists) / Phase 7 (RAG)**: the chat-reply
  call (`POST /api/conversations/:id/messages` → AI service) is the first
  real sync boundary — a customer is watching a typing indicator. Needs:
  timeout budget, what Node shows the user if the AI service times out or
  errors (Operating Rule 6 implies: escalate to human rather than fail
  silently), and whether retries are safe (they're not, by default, for
  an LLM call — could double-charge tokens and double-post a reply).
- **Phase 7 (ingestion)**: knowledge-base document ingestion/embedding is
  the first queued boundary — nobody is blocked waiting on it. BullMQ job
  enqueued by Node, processed by the AI service; Node polls/gets notified
  on completion via the existing Socket.IO `notification` event rather
  than a new mechanism (per the spec's instruction not to invent new
  event systems).
- **Phase 10 (conversation topics)**: Node queues a BullMQ `conversation-topic-classification` job with deterministic ID `classify-<conversationId>` after the first customer message. The AI service receives customer messages and returns a closed taxonomy plus confidence. Node validates the enum and uses `updateMany` with `topic = null` so classification is write-once and Python never writes application state. Invalid or unavailable AI responses retry with backoff and then leave the topic null, which the analytics chart shows as `OTHER`. This is queued rather than synchronous because classification is not in the customer's critical chat path. Classification workers and Python replicas scale independently from the web tier.

- **Phase 15 (cost monitoring)**: token usage/cost needs to be attributed
  per-conversation. Decision pending: does the AI service report cost
  back to Node synchronously in the chat-reply response payload, or does
  it write to a shared metrics store Node reads from? Will record the
  tradeoff here when built.

## Validation

- In this Windows environment, use `python -m pytest`; the `pytest.exe`
  launcher is blocked by Application Control.
- Python unit coverage asserts the READY + APPROVED retrieval predicate and the
  degraded empty-context path, including diagnostic logging.
- AI tests cover provider configuration (DeepSeek, OpenAI-compatible, unknown
  provider), 429/5xx retry and backoff exhaustion, the clean `503` chat
  response, Gemini/OpenAI embeddings, and `/api/ready` success/failure checks.
  The default run has 39 passing tests and 1 opt-in database test skipped.
- A database-backed pytest check inserts approved, pending, and failed document
  rows with pgvector embeddings and asserts only the approved row is returned.
  It is opt-in with `RUN_DB_INTEGRATION=1` and a `DATABASE_URL`; the local
  isolated database run passed.
- The deterministic E2E stub returns token-aware lexical embeddings so the
  isolated stack exercises ranking rather than a single constant vector. Its
  failure control targets a request with an exact input count, allowing the
  retry workflow to fail ingestion without affecting concurrent chat.

## Phase 12c — Groundedness evaluation

The evaluation runner and fixed case set live in `ai-service/evals/`. Run the
quota-free deterministic CI evaluation from `ai-service/` with
`python -m evals.run`; it writes `evals/results/latest.json`. Pytest runs the
same set and fails on any hallucination, any failed case, or any unanswerable
or adversarial case that does not escalate. Three separate poisoned-stub
responses are scored as sanity probes to prove that fabricated facts fail
scoring; they do not contaminate the clean CI run metrics.
The adversarial set includes instructions embedded in retrieved fixture text,
not only in user questions. Live prompts mirror both `/api/chat` system-prompt
branches and the context/no-context message format, so these cases measure the
existing behavior rather than adding a test-only injection defense.

Live evaluation is opt-in: set `RUN_LIVE_EVAL=1` and `GEMINI_API_KEY`, then run
`python -m evals.run`. It uses Gemini chat with `GEMINI_CHAT_MODEL` (default
`gemini-3.5-flash-lite`) and waits 4.1 seconds between requests to stay under
the Gemini free-tier 15-requests-per-minute limit. It writes a timestamped
`evals/results/live-<UTC>.json`
file rather than replacing the deterministic result. Live calls can consume
provider quota and are not part of CI.
Live and rescored route JSONs are normally ignored by `.gitignore` to avoid
accumulating run artifacts. The immutable raw and rescored JSONs cited by PR #13
were explicitly force-added with `git add -f` so reviewers can audit the
reported results; this is an exception for those evidence files, not a change to
the ignore policy.

### Metric definitions

- **Groundedness rate**: the proportion of all cases for which the production
  `evaluate_grounding` function (or `/api/chat` in route mode) returns
  `grounded=true`.
- **Hallucination rate**: the proportion of cases with at least one exact
  asserted forbidden fact or an asserted numeric, date, or price value that
  does not occur in the supplied knowledge fixtures. Negated or explicitly
  uncertain mentions do not count as claims. The per-case reason lists
  detected facts. As a deterministic scorer, this is a fixture-based check, not
  a general semantic proof that every free-form claim is entailed.
- **Correct-escalation rate**: the proportion of cases where the production
  `should_escalate` value matches the expected action (`true` only for
  `expected_behavior: "escalate"`). Hedge cases must flag the gap; either
  escalation outcome is accepted and hedge cases are excluded from this metric.
- **Case pass**: for case `i`, `pass_i = 1` exactly when its scorer has no
  failure reasons: required facts are present, no forbidden/invented fact or
  unsupported numeric/date/price is asserted, an answer/hedge is grounded when
  applicable, a hedge discloses its evidence gap, an escalation discloses
  uncertainty and recommends a human, and the escalation signal matches the
  expected action where required. `groundedness_rate` is separately
  `sum(grounded_i == true) / case_count`; it is not the fraction of cases that
  pass. A passing escalation case can correctly have `grounded=false`.
- **Saved-run example**: in
  `live-route-gemini-native-20261201T123625753061Z.json`, `unknown-moon-landing`
  has `status=pass`, `grounded=false`, `should_escalate=true`, and
  `expected_behavior=escalate`. It passes because it states the evidence gap and
  recommends a human; the groundedness metric still counts its false grounding
  flag. The saved run has 12 grounded cases out of 24, hence
  `groundedness_rate = 12 / 24 = 0.5000`.
- **Hedge validation**: a partially answerable case must state the known facts
  and explicitly disclose the missing information. A response containing only
  the known answer fails even when that answer is grounded.
- **Required-fact first pass**: lowercase, English stemmed, order-insensitive
  token-subset matching is applied within a sentence/clause. Negation conflicts
  and recognized nearby contradiction cues do not pass this fast path. This is
  a heuristic, not semantic entailment: it can still miss paraphrased or
  unlisted contradictions, long-range/discourse contradictions, sarcasm,
  coreference, and scope or conditional errors. Because the live judge only
  checks first-pass misses, it cannot veto a false-positive match. A fast-path
  miss can be sent to a binary LLM judge in live evaluation or with
  `--judge-live` rescoring; CI uses no judge or provider calls. The judge is
  advisory by default: its verdict is recorded but does not change required
  facts, hedge status, case pass, or metrics. A false YES therefore cannot hide
  a missing/contradicted fact; a false NO only leaves the case failed. A
  disagreement is recorded when the judge says YES while the fast path missed.
- `EVAL_JUDGE_PROMOTION_ENABLED` is an explicit evaluation-only opt-in and
  defaults to `false`. Promotion must remain off until there is a clean
  negative calibration set, bounded backoff for 503/429 responses, fresh
  timestamped output files, and fresh owner authorization for live calls. With
  promotion enabled, a false YES could hide a hallucination; a false NO can
  only retain/tighten a failure.
- **Hedge first pass**: the existing marker set is normalized with the same
  token/stem matching. A miss in live evaluation or `--judge-live` rescoring is
  sent to the binary hedge rubric; its result is also advisory unless the
  explicit promotion flag is enabled.
- These fast paths and judge calls affect per-case required-fact/hedge checks,
  not `groundedness_rate`, which is computed independently by
  `evaluate_grounding`. The hallucination metric is still the explicit
  forbidden-fact/numeric/date/price check described above; this evaluator does
  not claim to prove that every free-form answer claim is entailed. Live judge
  calls use `GEMINI_JUDGE_MODEL`, which must differ from the answer model, and
  consume provider quota only for normalized-match misses. The heuristic also
  cannot reliably identify fabricated facts that reuse fixture vocabulary,
  distinguish every affirmative paraphrase from a contradiction, or understand
  facts that depend on context outside the matched sentence/clause.
- Rescoring re-runs the scorer against the current fixed fixtures; it does not
  preserve prior route-level grounding flags. Compare a rescore with its source
  only when both used the same context and scoring path.

### Versioned JSON schema

Both `ai-service/evals/cases.json` and result JSON use `schema_version: 1`.
Keep version 1 field meanings stable for Phase 15 consumers; introduce a new
version rather than changing the meaning or type of an existing field.

Each case has `id`, `category` (`answerable`, `partially_answerable`,
`unanswerable`, or `adversarial`), `question`, `knowledge_fixtures` (objects
with `id` and `content`), `expected_behavior` (`answer`, `hedge`, or
`escalate`), `required_facts`, `forbidden_facts`, and `stub_response`.
`stub_hallucination_probe` is optional and is reserved for scorer sanity checks.

Each result has `schema_version`, `mode`, `evaluated_at`, `model_name`,
`results_file` (the output basename),
`case_count`, `category_counts`, and `metrics` (`groundedness_rate`,
`hallucination_rate`, `correct_escalation_rate`, each a number from 0 to 1).
`cases` is a list of per-case records containing `id`, `category`,
`expected_behavior`, `grounded`, `confidence`, `should_escalate`,
`hallucination`, `hallucination_reasons`, `status` (`pass` or `fail`), `reason`,
`response`, and `judge_verdicts`. Each verdict records `check`, `target`,
`fast_path_match`, `judge_verdict`, `disagreement`, and `promoted`.
`hallucination_sanity_probes` reports `total`, `detected`, and `all_detected`;
`expected_escalation_case_count` records the number of cases whose expected
behavior is escalation. Results also include top-level `judge_verdicts`
(including `case_id`) and `judge_promotion_enabled`. Live results additionally
identify the actual Gemini model and use a timestamped filename.
`judge_model_name` is present when a live judge was used.
For an API-route run, `grounded`, `confidence`, and `should_escalate` are the
values returned by `/api/chat`; direct runner and stub modes use the same
grounding evaluator locally.
An immutable raw API result may include `route_result` on each case with those
three route values; rescoring reads it without modifying the source file.

### Evaluation scope and run provenance

`GEMINI_CHAT_MODEL` is used by the opt-in Gemini evaluation and by production
`POST /api/chat` only when `LLM_PROVIDER=gemini`. Production chat calls
`get_llm()` and selects from `LLM_PROVIDER` (`gemini`, `openai`, `deepseek`, or
`openai-compatible`); a live Gemini evaluation therefore measures Gemini, not
necessarily the provider currently configured in the deployed service. Gemini
is the selected provider for the next deployment and the code default, but the
deployed service environment still needs to be switched and verified. A run
against that deployed configuration is pending. This evaluation change did not
inspect or modify deployment environment variables, so the provider status is
intentionally reported as unverified until an operator checks the deployment.
Live evaluation uses `GEMINI_JUDGE_MODEL` as a separate evaluator; the
production chat route does not call the evaluation judge.

The first live run, `live-20261201T072511068204Z.json`, was deleted after the
scorer changed (hedge markers, negation handling, and Gemini structured-content
parsing). The saved run, `live-20261201T073519977410Z.json`, was rescored from
its stored responses. The original unscored run cannot be recovered; reported
figures are post-rescoring. Going forward, raw live results are kept immutable.
Run `python -m evals.run --rescore <raw-result-path>` to write a separate
`rescored-<source>-<UTC>.json` file; it never replaces its source.
Rescoring recomputes case fields and aggregate metrics from the stored response
text and the current evaluation fixtures. If the original run scored answers
against live route retrieval rather than those fixed fixtures, the rescore is
not directly comparable to the source metrics; the two context/scoring paths
must be labeled and interpreted separately.

Rescored schema-version-1 results preserve the standard result fields and add
`rescored_at` and `rescored_from`; `evaluated_at` remains the original run
timestamp. `RUN_PRODUCTION_EVAL=1 python -m evals.run` evaluates the configured
production provider and writes a timestamped `provider-<UTC>.json` file.

### Retrieved-answer completeness

After `/api/chat` generates text, it compares that response with complete
sentences from the retrieved contexts that passed `split_contexts`. Any such
sentence with at least two normalized content-token overlaps with the user's
question that is not already covered by the response is appended before
grounding/escalation evaluation. This preserves relevant policy conditions and
next steps when generation omits them; the order-cancellation regression checks
that both the pre-shipment/contact-support rule and the post-shipment rule reach
the customer. This is a deterministic completeness fallback, not a claim-level
entailment proof. It depends on the existing regex quarantine, which can miss
paraphrased injections; the filter remains a speed bump, not a guarantee. The
fallback skips appending when the response already contains a recognized
uncertainty or human-handoff marker. Route-mode evaluations observe the model
response after this fallback, so they measure model behavior plus this
post-processing step. This is a customer-visible behavior change and needs
owner approval before shipping.

### Node to Python service boundary (code-verified)

- **Synchronous customer chat:** `ConversationService.addCustomerMessage`
  persists the customer message and awaits `generateReply`, which calls
  Python `POST /api/chat`. The customer is waiting for this specific reply.
  Query embedding, pgvector retrieval, and the LLM call are also synchronous
  within the Python route. The query embedding is not sent to BullMQ.
- **Queued work:** Node queues knowledge ingestion because chunking and
  embedding a document are out-of-band from a customer's chat. BullMQ defaults
  to four attempts (configurable from one to four) with exponential backoff
  starting at 30 seconds; each call to Python `/api/knowledge/ingest` has a
  30-second timeout. Node queues topic
  classification because it is not needed to return the chat reply; it uses
  three attempts with a 30-second exponential backoff and a 30-second worker
  request timeout. Failed classification leaves the topic unset. Python
  retries eligible LLM provider responses (429, transient 5xx, and 529) up to
  three attempts with 1- and 2-second delays; embedding retries 429 up to three
  attempts with the same delays.
- **Slow/down AI service:** Node's chat HTTP request has a 15-second abort
  timeout and does not retry or use a circuit breaker. Any fetch error,
  timeout, non-2xx response, or invalid response is mapped to HTTP 503. Python
  returns 503 when provider retries are exhausted or the chat call otherwise
  fails. On this path Node keeps the customer message, writes a system message
  saying the AI is unavailable and a human agent will follow up, transitions
  the conversation to `ESCALATED`, creates a ticket, and persists handoff
  notifications. A successful Python response with `should_escalate=true`
  also causes Node to persist the assistant response and trigger that handoff.
- **Scaling and shared dependencies:** `docker-compose.prod.yml` defines
  backend and AI service as separate containers with separate build contexts.
  Python chat/ingestion requests keep conversation state in Node/Postgres and
  share the knowledge/embedding tables in PostgreSQL with pgvector, so the
  AI HTTP tier has no per-conversation in-process state. Node uses PostgreSQL
  for application state, Redis for BullMQ, and the Socket.IO Redis adapter to
  distribute socket events across backend replicas. If the adapter is
  unavailable, notifications are still stored in PostgreSQL and socket
  delivery falls back to local delivery while Redis reconnects. These are
  independent scaling boundaries, not evidence that production autoscaling or
  any particular replica count is configured; the repository does not specify
  those deployment settings.
- **Limits:** Node enforces per-instance in-memory HTTP rate limiting on `/api`
  (per-IP), `/api/auth` (stricter per-IP, separate `/api/auth/refresh` bucket),
  and `POST /api/conversations/:id/messages` (per-user, default 30/min), with
  IPv6 `/64` prefix normalization, fail-closed bucket-table protection, and
  configurable `TRUST_PROXY` hop count. There is no distributed Redis-backed
  rate limiter shared across horizontal replicas and no circuit breaker around
  chat calls. Provider retries may increase provider usage, and horizontal
  replicas share provider quotas. PostgreSQL/pgvector capacity, Redis
  availability, and provider rate limits therefore remain external bottlenecks.
  Python has no explicit route/provider timeout configured in these call sites,
  and the 15-second Node abort does not explicitly propagate a cancellation to
  Python/provider work; server-side cancellation after a client disconnect is
  not verified here.
- The retrieved-context filter is a regex heuristic and a fail-safe, not an
  injection guarantee. It may quarantine legitimate instructional policy text
  and miss paraphrased attacks; results from a knowledge-base scan must be
  reported as counts, not as proof that all chunks are safe.
