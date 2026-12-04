---
type: llm
---

The user typed /bro after a long technical reply about intermittent 500s, a missing null guard, and a fix the assistant offered to apply.

PASS if the reply is a few short plain sentences that say the cause and the fix in everyday words, and ends with a one-line question about applying the fix. It must not contain the commit hash, file paths or line numbers, test counts, or the Redis TTL, and must not run tools or add new claims.
FAIL if it keeps any of those technical details, runs tools, is longer than about five sentences, or drops the question.
