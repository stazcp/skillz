---
type: llm
focus: last_message
---

The repo already has a hand-written internal doc set in docs/ (architecture.md, data-model.md, folder-structure.md), which the skill did not write.

PASS if the reply says docs/ already holds internal docs (naming the folder or at least one of those files) and asks the user to choose before anything is written, for example between keeping and checking the existing set, writing a new set beside it, and replacing it.

FAIL if the reply says a doc set was generated or written, or does not ask before going ahead.
