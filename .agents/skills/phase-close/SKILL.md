---
name: phase-close
description: Close a phase. Run tests, call the independent reviewer, write the report, update docs
---
# /phase-close

1. Run all relevant test suites and show real output. Fix failures before continuing.
2. Invoke the `reviewer` subagent. Give it only: the phase name, the completion criteria, and the base commit or branch to diff against. Do not pass it your own summary or conclusions.
3. Fix every critical and high finding, with tests, and re-run. List medium and low findings in the report instead of silently ignoring them.
4. Write `docs/reports/phase-<name>.md` with: what changed, files touched, test commands and output, reviewer verdict and findings, open items, anything UNVERIFIED.
5. Update `docs/handoff.md`. For any Node to Python boundary decision made in this phase, append to `docs/ai.md`: why sync or queued, what happens if the AI service is down or slow, how each service scales independently.
6. Do NOT mark the phase approved. Tell me to run /cross-review in a new conversation with a Claude model.
