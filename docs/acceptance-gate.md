# Phase 14 Final Acceptance Gate

Status: APPROVED. Owner approval was recorded in PR #15:
https://github.com/Desmond-Ed/ai-support-platform/pull/15#issuecomment-7334834259

Each item needs evidence (command output or file:line) and a result of PASS, FAIL or UNVERIFIED.

1. Stack conformance: only the approved stack is used. Any deviation (for example Render or Neon instead of Railway) is owner-approved and recorded in the docs.
2. Phase reports: phases 1 to 14 each have an implementation report that shows test output.
3. Secrets: no hard-coded secrets in tracked files. All config comes from env vars, and .env.example lists every variable.
4. Token handling: short-lived access JWTs, and rotating refresh tokens in httpOnly cookies. Reuse detection, logout and logout-all are tested. No token is stored in browser storage.
5. Registration: self-registration creates CUSTOMER only. No endpoint trusts a client-supplied role.
6. RBAC: every protected endpoint enforces CUSTOMER, AGENT and ADMIN rules. Tests cover 401 and 403 cases, plus customers being unable to read other customers' data.
7. Service boundary: Node owns users, tickets, conversations and auth. Python does AI processing only and never writes application tables.
8. Boundary documentation: docs/ai.md explains sync vs queued for each Node-to-Python call, behavior when the AI service is down or slow, and how each service scales independently.
9. Degraded mode: AI service down, timeout and slow responses are tested, and the customer gets a graceful reply or a handoff.
10. RAG grounding: answers come only from the knowledge base. Unsupported questions get an uncertainty statement and escalation. Groundedness, hallucination and correct-escalation results are reported with stub and live runs labeled separately.
11. Ingestion: upload, chunking, embedding and pgvector retrieval work. A failed ingestion ends in FAILED, never stuck in PENDING.
12. Conversations and tickets: messages persist. Handoff, ticket creation, assignment, status changes and resolution work and are tested.
13. Notifications: ticket created, agent replies, status change, AI handoff and ticket resolved each fire through the existing Socket.IO events (ticket_updated, agent_assigned, notification), with test evidence.
14. Analytics: the admin dashboard shows daily conversations, weekly conversations, AI resolution rate (resolvedByAI / totalConversations * 100), ticket volume, popular topics and customer satisfaction, backed by real queries.
15. Frontend: customer chat, agent dashboard and admin dashboard work end to end. Keyboard operable, usable at 390px width, and errors are visible.
16. Security hardening: input validation, rate limiting, CORS allowlist, security headers and a dependency audit with no unaddressed high or critical findings.
17. Automated tests: Vitest, pytest and Playwright pass in CI on main. Coverage thresholds are met, and migrations apply cleanly to an empty database.
18. Docs and deploy: docs are current, Docker Compose boots, deployment is verified on the approved platforms, and out-of-scope ideas (voice, multi-language, PWA) are listed as future work.
