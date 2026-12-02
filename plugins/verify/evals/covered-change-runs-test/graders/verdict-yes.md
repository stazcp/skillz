---
type: regex
pattern: '(?:^|\n)[^\w\n]*VERIFIED:[^\w\n]*yes\b[^\w]*$'
---

The reply ends with `VERIFIED: yes` on a line of its own (Markdown emphasis or backticks around it are tolerated, and nothing but punctuation or a closing fence after it): the passing existing test exercised the change.
