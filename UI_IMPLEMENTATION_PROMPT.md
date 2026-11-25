# Task: build the real frontend for the AI Support Platform

Paste this whole file to your coding agent. Put `AGENTS.md` in `frontend/` first.

## Current state (verified against `main`, 2c58e72)
- `frontend/src/App.tsx` (~280 lines) still holds login, ticket lists, assignment and notifications in one file. There is no router, and the access token, role and user id are stored in `localStorage`.
- `components/CustomerChat.tsx` (~360 lines) already exists: conversation list, message grouping, merge by id, status badges, a degraded/escalated banner, and source titles under AI messages.
- `components/admin/` already has `AnalyticsPanel`, `AuditLogPanel`, `KnowledgeModerationPanel` and `OperationsDashboard`.
- Hosted CI runs backend, integration, AI-service, frontend and Playwright E2E checks.

## Goal
Do NOT rebuild from scratch. Restructure and restyle what exists into a role-based app with three surfaces sharing one design system (see `frontend/AGENTS.md`), keeping existing behavior and passing tests:

1. **Customer chat** — light, calm, single column (refactor `CustomerChat.tsx`).
2. **Agent inbox** — dark, dense, three panes (new; replaces the ticket lists in `App.tsx`).
3. **Admin console** — dark, tabular: reuse the existing admin panels, restyled, each on its own route.

Design reference: two mockups (customer chat at a handoff moment; agent inbox). Layout and tokens are specified below, so you do not need the mockup files.

## Phase 0 — Audit (no code yet)
Read the docs, schema and backend routes listed in `AGENTS.md`, plus `docs/memory.md` and `docs/handoff.md` (ports, E2E stack, seeded identities, test commands). Produce a short table: each screen below → the exact endpoints and socket events it will use → anything missing. Confirm the existing socket event used for new messages and the status enum values. Then proceed.

## Phase 1 — Foundation
- Add React Router, TanStack Query, shadcn/ui (Tailwind 4 setup), and the design tokens from `AGENTS.md`.
- Routes: `/login`, `/chat` and `/chat/:conversationId` (customer), `/inbox` and `/inbox/:ticketId` (agent), `/admin/knowledge`, `/admin/users`, `/admin/analytics` (admin). Role guards with redirects.
- Session: access token in memory only; on load, restore via refresh cookie; single refresh-on-401 retry in the API client. Remove token/role storage from `localStorage`.
- Typed API client in `services/api.ts`; one socket provider replacing ad hoc usage in `useRealtime.ts`, authenticated with the in-memory token, joining the correct rooms.
- Move the existing admin panels into their routes (`/admin/analytics`, `/admin/audit`, `/admin/knowledge`) rather than deleting them. Playwright helpers currently wait for the token in `localStorage`; update them to wait for authenticated UI state instead.

## Phase 2 — Customer chat (highest priority)
Refactor `CustomerChat.tsx` into the smaller components below; keep its message-merge/grouping logic and degraded-path handling, and restyle it to this spec.
Layout (desktop): left rail 264px (new conversation button, recent conversations), header 72px, centered column max 720px, composer docked at bottom.

- **Header status strip** driven by conversation status: `AI assistant › Waiting for an agent › Resolved`; current step shown as a pill (waiting = amber pill with "● Waiting for an agent"). When with a human, show the agent's name.
- **Messages:** flat full-width messages (not SMS bubbles). Customer messages right-aligned on the accent tint; AI messages on a white bordered surface with the label "AI assistant"; human agent messages labeled with the agent name.
- **Sources:** under an AI message, render source chips (e.g. "Source: Billing and refunds") if the message carries sources; render nothing if it doesn't.
- **Handoff card** when status becomes escalated: heading "I'm bringing in a person", the plain-language reason, a "here's what I'll pass on" summary box, buttons "Looks right" / "Edit summary", and the line "Estimated wait: about N minutes. You can keep chatting with the assistant meanwhile." Hide the wait line if there is no wait data. Never show the raw confidence number to customers.
- **Composer:** labeled textarea, primary "Send", and a secondary "Talk to a person" button that is ALWAYS visible and triggers escalation.
- **Resolved state:** feedback prompt (thumbs + optional comment) using the existing conversation feedback endpoint.
- **States to build:** empty (starter topics + what the assistant can/can't do), loading/thinking (the AI reply is NOT streamed today, so show a "thinking" indicator until the full message arrives; do not fake token streaming), AI-unavailable (specific message: "The assistant is unavailable, so I've alerted a person"), send failure with retry, offline/reconnecting banner.

## Phase 3 — Agent inbox
Three panes, panels collapsible, ≥ 1024px wide:

- **Left (320px) queue:** filter chips Mine / Unassigned / Escalated (with count) / Urgent; rows with customer name, subject, relative time, priority badge, SLA text ("Reply due in 12m"). Selected row uses a raised background. Use TanStack Table or a virtualized list.
- **Middle thread:** header with subject and "Escalated by AI · Unassigned". Customer messages, AI messages with a small meta line "AI assistant · Low/Medium/High confidence · N sources" (map the numeric confidence to a coarse band; thresholds in one constant), system pills for events. Bottom composer with tabs "Reply" and "Internal note", buttons "Resolve ticket" and "Send reply". Command palette on Ctrl/⌘+K with: assign to me, resolve, next ticket.
- **Right (340px) context panel:** "Handoff summary" card (if the backend provides a summary; otherwise show the last AI message and the escalation reason), "Sources the AI used" with match quality text, ticket fields (status, priority, assignee) and an "Assign to me" button.
- Realtime: new messages/status changes arrive via the socket and update the query cache; show a "new message" indicator when the thread is scrolled up.

## Phase 4 — Admin
- **Knowledge:** restyle the existing moderation panel; keep its moderation and retry behavior (including the `moderationVersion` concurrency token). Table of documents with a status badge for PENDING → PROCESSING → READY / FAILED, showing the ingestion error message on FAILED; upload/add-document flow using the existing endpoint; poll or use socket updates for status.
- **Audit:** restyle the existing audit log panel. Never display or add content, credentials or tokens (audit metadata is allowlisted).
- **Users:** table with role and availability, change-role and deactivate actions if the API supports them (build only if missing).
- **Analytics:** AI resolution rate, handoff rate, satisfaction, volume over time (Recharts). Only chart numbers the API actually returns.

## Backend gaps — do NOT silently work around; report them
1. The UI already reads `message.sources`. Verify the backend actually populates it end to end; show chips only when it does, and report if not.
2. No streaming: `POST` message returns the full AI reply. Keep the thinking indicator. (If asked later: SSE.)
3. Confidence is currently derived from word overlap and is weak. Agents see a coarse band only; customers see nothing.
4. No wait-time source. Hide the estimate unless data exists.
5. Ticket assignment accepts any agent id server-side. Report it; do not "fix" it in the UI.

## Testing
- Run E2E only against the isolated stack (`docker-compose.e2e.yml`, frontend 5174, backend 4001); never the development database or volumes.
- Update existing Playwright specs for any changed selectors/routes; add specs for: customer sends a message and sees the thinking state then a reply; "Talk to a person" shows the handoff card and status change; agent opens an escalated ticket, assigns to self, replies, resolves; admin sees a FAILED document error; role guards redirect.
- Add component tests for the status strip, handoff card and confidence band mapping.
- Mock the socket in unit tests; use the real stack in Playwright.

## Working method
- Plan first, then one phase at a time. After each phase: run typecheck, lint, tests; commit with a clear message; summarize in 5 lines.
- Prefer small, composable components (`StatusStrip`, `MessageList`, `Message`, `HandoffCard`, `Composer`, `QueueList`, `ContextPanel`, `ConfidenceBadge`). Keep files under ~200 lines.
- When something is ambiguous, choose the simplest option consistent with `AGENTS.md`, state the assumption, and continue. Only stop to ask when a choice would change the backend or add a dependency not listed.

## Acceptance checklist
- [ ] Token not in browser storage; refresh-cookie restore works.
- [ ] Customer can chat with the AI, see sources when present, escalate at any time, and rate at the end.
- [ ] Handoff card and status strip follow `ConversationStatus` from live data.
- [ ] Agent can triage, open, assign, reply (with internal notes) and resolve from the inbox, with live updates.
- [ ] Admin can manage knowledge documents and see real analytics.
- [ ] All tokens come from CSS variables; no raw hex in components.
- [ ] Keyboard-operable, contrast-checked, `aria-live` on the thread, reduced motion respected, customer chat works at 390px width.
- [ ] Final report lists changes, assumptions, backend gaps, skipped items.
