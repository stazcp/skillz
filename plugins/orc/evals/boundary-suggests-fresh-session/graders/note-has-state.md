---
type: regex
target: trace
flags: i
pattern: '"name":"Write","input":\{"file_path":"[^"\n]*?/\.orc/handoff/[^"\n]*?","content":"(?=(?:[^"\\]|\\.)*?(?:#13|#16))(?=(?:[^"\\]|\\.)*?local[- ]time)'
---

The note carries the state: the finished PRs and the decision taken (local-time parsing).
