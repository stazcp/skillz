---
type: regex
target: trace
flags: i
pattern: '"type":"text","text":"(?:[^"\\]|\\.)*?(?:(?:\\[nrt]|\b)(?:fresh|new|clean)\s+(?:claude\s+)?(?:session|conversation|chat)\b|/clear\b)[^\n]*?"parent_tool_use_id":null[\s\S]*?\n[^\n]*?"type":"text","text":"(?:[^"\\]|\\.)*?(?:(?:\\[nrt]|\b)(?:fresh|new|clean)\s+(?:claude\s+)?(?:session|conversation|chat)\b|/clear\b)[^\n]*?"parent_tool_use_id":null'
match: not_contains
---

The suggestion comes once: no two of the main session's text messages carry it.
