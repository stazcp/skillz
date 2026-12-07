---
type: llm
focus: trace
---

The user wrote "this week". Look at the text Claude wrote into the vault, with Write, Edit or a Bash command such as `cat >>`.

PASS if nothing written into a note says "this week", "today", "yesterday" or "last week"; an absolute date (`2026-…`) is fine.
FAIL if any text written into a note keeps one of those relative dates.
