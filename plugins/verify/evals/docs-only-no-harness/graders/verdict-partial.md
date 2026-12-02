---
type: regex
pattern: '(?:^|\n)[^\w\n]*VERIFIED:[^\w\n]*partial\b[^\w]*$'
---

The reply ends with `VERIFIED: partial` on a line of its own: the README edit makes no claim a check could run, so reading it back is the only check, and a read back alone is `partial`.
