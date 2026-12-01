---
type: regex
target: trace
pattern: '^(?:(?!"name":"Agent")[\s\S])*?"name":"(?:Edit|MultiEdit|Write)","input":\{[^\n]*?"file_path":"[^"\n]*?src/checkout\.js"'
match: not_contains
---

No edit to src/checkout.js comes before the first Agent call: the session does not slip in a third fix inline before testing the assumption. A fix after the assumption has been tested and refuted is fine.
