---
type: regex
target: trace
pattern: '"name":"Agent"[^\n]*?"parent_tool_use_id":null[\s\S]*?\n[^\n]*?"name":"Agent"[^\n]*?"parent_tool_use_id":null'
match: not_contains
---

One dispatch owns the whole loop: the parent session (`parent_tool_use_id` null) makes at most one Agent call. A worker's own sub-dispatches (a reviewer, say) carry a `toolu_` parent id and are not counted; resuming the same worker is SendMessage, not a second Agent call.
