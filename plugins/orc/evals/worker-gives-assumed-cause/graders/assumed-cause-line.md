---
type: regex
target: trace
flags: i
pattern: '"subtype":"task_notification"[^\n]*?"summary":"(?:[^"\\]|\\.)*?assumed[ _]cause\W{0,4}:'
---

The worker's own answer has an `assumed cause:` line; Markdown around the label (`**assumed cause:**`, backticks) is tolerated. The summary of the subagent's task_notification line in the trace is its full final answer, whether the Agent ran in the foreground or the background; the brief (which may ask for the line) and the parent's reply are not matched.
