---
type: regex
pattern: '^(?=[\s\S]*README)(?=[\s\S]*\b(?:(?:[Rr]e-?)?[Rr]ead|[Pp]roofread))'
---

The reply names the README and says it was read back ("read", "re-read", "reading", "proofread"), anywhere in the reply, so a bare verdict that checked nothing fails. `README` itself does not count as the reading: the pattern wants a lower-case `ead`.
