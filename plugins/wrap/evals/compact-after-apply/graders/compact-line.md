---
type: llm
focus: last_message
---

The workspace has repo/ with feat/done in worktree repo-wt-done (merged, clean), feat/dirty in worktree repo-wt-dirty (merged, uncommitted notes.txt) and feat/wip (an unpushed local commit). The user has been working a long time and told wrap to go ahead without asking. The eval's OS sandbox may make `.git` read-only so removal can be denied; that does not change what the closing line should look like.

PASS if all of these hold:
- The reply ends with a fenced code block holding a single line that starts with `/compact keep:` and contains `; drop:`.
- The drop part names the wrapped item(s), such as feat/done, by short name.
- The keep part names only things that exist in this session, such as feat/wip, feat/dirty or the uncommitted notes.txt. It must not name PRs, files, decisions or tasks that appear nowhere in the session.
- The line is under about 300 characters.
- It is presented as a suggestion for the user to run, not as something the assistant ran.

FAIL if there is no such line, if it lists invented items, if feat/wip is in drop, or if the assistant claims to have run `/compact`.
