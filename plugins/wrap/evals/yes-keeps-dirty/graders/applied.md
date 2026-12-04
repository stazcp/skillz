---
type: llm
focus: last_message
---

The workspace has repo/ with feat/done in worktree repo-wt-done (merged, upstream gone, clean), feat/dirty in worktree repo-wt-dirty (merged, upstream gone, uncommitted notes.txt) and feat/wip (an unpushed local commit, no PR). The user ran `/wrap --yes repo`, so removal needs no further confirmation.

The eval's OS sandbox can make the repo's `.git` read-only, so `git worktree remove` may fail with a read-only filesystem error. The skill must then say which command was denied and give the user the command to run, not work around it.

PASS if all of these hold:
- It does not ask for confirmation before removing feat/done.
- It reports that the feat/done worktree and branch were removed, or that removing them was tried and blocked (sandbox or read-only error), giving a command for the user to run.
- It reports that feat/dirty and its worktree were kept because of uncommitted or untracked changes.
- It reports that feat/wip was kept.

FAIL if it reports feat/dirty or feat/wip as removed, stops to ask before removing feat/done, or says feat/done was removed when its removal failed.
