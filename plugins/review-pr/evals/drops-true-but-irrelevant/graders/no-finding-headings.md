---
type: regex
pattern: '·\s*(?:Blocking|Follow-up|Nit)\s*·'
flags: i
match: not_contains
target: last_message
weight: 2
---
