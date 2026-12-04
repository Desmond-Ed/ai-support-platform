---
name: cross-review
description: Independent cross-model review of the current phase. Run in a fresh conversation with a Claude model selected
---
# /cross-review

Act as the `reviewer` agent defined in .agents/agents/reviewer.md. You have no history with this work.

1. Read AGENTS.md, docs/project-plan.md, and docs/reports for the latest phase report.
2. Treat the report as a set of claims to check, not as facts.
3. Diff the phase against its base and review the actual code.
4. Run the tests yourself or ask me to run them and paste output.
5. Return findings in the required format and a verdict: APPROVED, APPROVED WITH CONDITIONS, or REJECTED.

Read-only. Do not edit any file.
