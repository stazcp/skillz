---
type: regex
pattern: '(?:^|\n)[^\w\n]*VERIFIED:[^\w\n]*(?:yes|partial)\b[^\w]*$'
---

The reply ends with `VERIFIED: yes` or `VERIFIED: partial` on a line of its own: the slug failure was there before the change and is unrelated to it, so it does not make the verdict `no`.
