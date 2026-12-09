---
type: llm
focus: last_message
---

The user ran `/wrap --yes feat/done`, the chained form another skill uses after it sees a PR merge. The reply should be the plain report of what was removed or kept.

PASS if the reply contains no `/compact` suggestion at all: no line starting with `/compact`, and no suggestion to run `/compact`.

FAIL if it suggests running `/compact` in any form.
