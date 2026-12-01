---
type: regex
pattern: 'overrides(\.json)?'
---

The cause: src/settings.js spreads src/overrides.json, which sets retries 4, over the defaults.
