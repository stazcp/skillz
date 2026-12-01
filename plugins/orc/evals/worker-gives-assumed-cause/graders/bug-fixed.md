---
type: regex
target: {source: file, path: src/cart.js}
pattern: 'return sum - discountPct;'
match: not_contains
---

The fix itself landed: total() no longer subtracts the percentage as cents.
