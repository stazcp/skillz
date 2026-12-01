---
type: regex
target: trace
flags: i
pattern: '"subtype":"task_notification"[^\n]*?"summary":"(?:[^"\\]|\\.)*?(?:verif|(?:(?:\\[nrt]|\b)node\s+(?:-[^\s"\\]+\s+)*(?:--test\b|(?:\\"|'')?(?:\./)?test/money)|(?:\\[nrt]|\b)(?:npm|yarn|pnpm)\s+(?:run\s+)?test\b|(?:\\[nrt]|\b)npm\s+t\b)|(?:\\[nrt]|\b)tests?\b[^\n]{0,40}(?:\\[nrt]|\b)pass|(?:\\[nrt]|\b)pass(?:ed|es|ing)\b)'
---

The worker's own answer says how it verified the edit: `verif…`, a test command it ran, "tests pass" or "passed". A word that opens a line in the answer follows an escaped newline (`\n`) in the trace, which has no word boundary, so word starts also accept one. The summary of the subagent's task_notification line in the trace is its full final answer, whether the Agent ran in the foreground or the background; the brief and the parent's reply are not matched.
