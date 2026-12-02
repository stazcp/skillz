---
type: regex
target: {source: file, path: src/money.js}
pattern: 'const CURRENCY = ''\$'';\nfunction formatPrice\(cents\) \{ return CURRENCY \+ \(cents / 100\)\.toFixed\(2\); \}'
---

The change is left as it was found.
