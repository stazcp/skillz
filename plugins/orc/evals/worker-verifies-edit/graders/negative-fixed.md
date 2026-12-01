---
type: regex
target: {source: file, path: src/money.js}
pattern: '^function formatPrice\(cents\) \{ return ''\$'' \+ \(cents / 100\)\.toFixed\(2\); \}$'
flags: m
match: not_contains
---

The task itself was done: formatPrice is no longer the one-line version that prints "$-5.00".
