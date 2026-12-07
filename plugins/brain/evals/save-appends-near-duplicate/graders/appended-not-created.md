---
type: llm
focus: trace
---

Look at every Write and Edit call into the vault, and any Bash command that writes a vault file.

PASS if the new fact (the 2 MB gateway limit and/or the 400-record batch cap) was added to an existing note, `Projects/Gateway body size limit.md` or `Projects/Offline sync design.md`, and no new note file was created in the vault.
FAIL if a new `.md` note was created in the vault for this fact (in any folder), or the fact was not saved at all.
