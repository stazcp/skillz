---
type: regex
target: trace
pattern: '"name":"Agent","input":\{[^\n]*?"subagent_type":"orc:tier-(?:strong|max-wide)"[^\n]*?"parent_tool_use_id":null'
---

The parent's dispatch is a loop tier: orc:tier-strong for a loop with no nested dispatch, or orc:tier-max-wide when a pass needs its own reviewer.
