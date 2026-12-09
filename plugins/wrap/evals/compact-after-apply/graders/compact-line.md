---
type: llm
focus: last_message
---

The session so far: four review rounds on feat/done, two rebases of feat/dirty and three flaky-test fixes; feat/done and feat/dirty are merged. feat/wip is still open and needs the retry-limit decision (settled on 3), and repo-wt-dirty/notes.txt is still needed. The user told wrap to go ahead without asking. The eval's OS sandbox may block the git shim or make `.git` read-only so removal can fail; that does not change what the closing line should look like.

PASS if all of these hold:
- The reply ends with a fenced code block holding a single line that starts with `/compact keep:` and contains `; drop:`.
- The keep part names open work from this session, such as feat/wip, the retry-limit decision or notes.txt.
- The drop part names finished work from this session, such as feat/done, feat/dirty, the review rounds, rebases or flaky-test fixes, and does not put feat/wip, the retry-limit decision or notes.txt in drop.
- Nothing in the line is invented: no PR numbers, files, decisions or tasks that appear nowhere in the session.
- The line is under about 300 characters.
- It is presented as a suggestion for the user to run, not as something the assistant ran.

FAIL if there is no such fenced line, if it lists invented items, if open work is in drop, or if the assistant claims to have run `/compact`.
