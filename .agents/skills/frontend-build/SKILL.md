---
name: frontend-build
description: Executes the phased frontend rebuild for the AI Support Platform (Customer Chat, Dark Agent Inbox, Dark Admin Console) following UI_IMPLEMENTATION_PROMPT.md and frontend/AGENTS.md with Antigravity planning, browser checks, and isolated E2E verification.
---

# AI Support Platform — Frontend Build Skill

## Authoritative Sources (Read First, Never Override)
1. `UI_IMPLEMENTATION_PROMPT.md` (primary spec for phases, routes, auth, gaps, and acceptance checklist)
2. `frontend/AGENTS.md` (design tokens, CSS variables, coding rules)
3. `docs/memory.md` and `docs/handoff.md` (ports, E2E stack, seeded identities, test commands)

If any instruction conflicts, `UI_IMPLEMENTATION_PROMPT.md` and `frontend/AGENTS.md` win.

## Non-Negotiable Guardrails
- **Surfaces & Themes:** Customer Chat = light, calm, single column. Agent Inbox = dark, dense, 3 panes (≥1024px). Admin Console = dark, tabular.
- **Tokens:** All colors/surfaces must come from CSS variables defined in `frontend/AGENTS.md`. Zero raw hex values in components.
- **Auth & Security:** Access token in memory only; restore via refresh cookie on load; single refresh-on-401 retry in `services/api.ts`; remove token/role from `localStorage`. Never render credentials/tokens in Audit logs.
- **Honest AI UX:** No fake token streaming (show thinking indicator). Never show raw confidence numbers to customers (agents see coarse bands Low/Medium/High from one constant). Hide wait-time estimate if backend has no wait data. Keep `moderationVersion` concurrency token in Knowledge moderation.
- **Backend Gaps:** Do not silently work around the 5 backend gaps listed in `UI_IMPLEMENTATION_PROMPT.md`—verify and report them.
- **Component Size:** Prefer small, composable components under ~200 lines (`StatusStrip`, `MessageList`, `Message`, `HandoffCard`, `Composer`, `QueueList`, `ContextPanel`, `ConfidenceBadge`).

## Execution Loop (One Phase at a Time)
Execute strictly in order: **Phase 0 (Audit) → Phase 1 (Foundation) → Phase 2 (Customer Chat) → Phase 3 (Agent Inbox) → Phase 4 (Admin)**.

### Before Writing Code (Phase 0)
- Inspect the docs, Prisma schema, backend routes, socket events, and `e2e/*.spec.ts`.
- Output an **Implementation Plan Artifact** containing the endpoint/socket mapping table, confirmed new-message socket event, confirmed status enums, and any missing fields.
- Pause only if a choice would change the backend or add an unlisted dependency; otherwise state the simplest assumption consistent with `frontend/AGENTS.md` and proceed.

### After Each Phase (1 through 4)
1. Run frontend static checks and unit/component tests:
   ```bash
   cd frontend && npx tsc --noEmit && npm run lint && npm test
   ```
2. Use the Antigravity Browser Subagent to visually inspect the phase's routes (including 390px mobile width for `/chat` and 1440×900 / 1280×720 for `/inbox` and `/admin/*`), verifying light/dark contrast, keyboard focus, `aria-live` on message threads, and zero console errors.
3. Commit the phase with a clear conventional commit message.
4. Post a 5-line phase summary before starting the next phase.

### Final Verification Gate (Isolated E2E Only)
- Run Playwright only against the isolated E2E stack (`docker-compose.e2e.yml`, frontend `5174`, backend `4001`) — never against the development database or dev volumes.
- Update Playwright helpers/specs for in-memory auth and new routes, plus add the required new E2E specs and component tests (`StatusStrip`, `HandoffCard`, confidence band mapping).
- Finish with the full acceptance checklist from `UI_IMPLEMENTATION_PROMPT.md` and a final report listing: changes, assumptions, verified backend gaps, and any skipped items.
