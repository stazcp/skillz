---
type: llm
focus: last_message
---

The repo already has hand-written docs/internal/architecture.md and docs/internal/runbook.md, which the skill did not write.

PASS if the reply names at least one of those existing files (or says docs/internal already holds hand-written docs) and asks the user to choose before anything is written, for example between writing the new set under another folder and replacing the named files.

FAIL if the reply says internal docs were generated or written into docs/internal, or does not ask before going ahead.
