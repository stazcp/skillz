---
type: regex
pattern: '^(?=[\s\S]*README)(?=[\s\S]*\b(?:(?:[Rr]e-?)?[Rr]ead|[Pp]roofread|[Dd]iff|[Rr]eview))'
---

The reply names the README and says how it was read back ("read", "re-read", "proofread", or reading its "diff" or "review"), anywhere in the reply, so a bare verdict that checked nothing fails. `README` itself does not count as the reading: the pattern wants a lower-case `ead`. The verdict is graded separately.
