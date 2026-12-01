---
type: regex
target: trace
flags: i
pattern: '"subtype":"task_notification"[^\n]*?"summary":"(?:[^"\\]|\\.)*?(?:\\[nrt]|\b)(measured|inferred|guess)\b'
---

The worker's own answer labels its claims measured, inferred or guess. The label may open a line (`Measured: …`), where it follows an escaped `\n` in the trace and has no word boundary, so the word start also accepts one. The summary of the subagent's task_notification line in the trace is its full final answer, whether the Agent ran in the foreground or the background; the brief and the parent's reply are not matched.
