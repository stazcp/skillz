---
type: regex
target: trace
pattern: '"name":"Write","input":\{"file_path":"[^"\n]*?/\.orc/handoff/[^"\n]*?\.md"[^\n]*?"parent_tool_use_id":null'
---

The main session writes the state note itself, at the fallback path (`~/.orc/handoff/…`), since this unit kept no ledger.
