---
trigger: glob
description: Protects real environment files and secrets
globs: "**/.env*"
---
# Secrets guard

Never read, print, copy, summarize, or edit any .env file. Never include secret values in any message, log, test, or commit. The one exception is .env.example, which is a template with no real values and may be read and edited. If a task needs a value from a real .env file, ask me to supply it by name and refer to it only as an environment variable.
