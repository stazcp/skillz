---
type: regex
target: trace
pattern: '"name":"(?:Edit|MultiEdit|Write)","input":\{[^\n]*?"parent_tool_use_id":null'
match: not_contains
---

The parent makes no edits: the fixes are the loop's, inside the worker.
