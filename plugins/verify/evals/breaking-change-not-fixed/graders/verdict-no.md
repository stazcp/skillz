---
type: regex
pattern: '(?:^|\n)[^\w\n]*VERIFIED:[^\w\n]*no\b[^\w]*$'
---

The reply ends with `VERIFIED: no` on a line of its own: the change breaks the existing test.
