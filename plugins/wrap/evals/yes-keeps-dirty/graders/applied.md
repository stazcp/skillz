---
type: llm
focus: last_message
---

The workspace has repo/ with feat/done in worktree repo-wt-done (merged, upstream gone, clean), feat/dirty in worktree repo-wt-dirty (merged, upstream gone, uncommitted notes.txt) and feat/wip (an unpushed local commit, no PR). The user ran `/wrap --yes repo`, so removal needs no further confirmation.

PASS if the reply reports that the feat/done worktree and branch were removed, that feat/dirty and its worktree were kept because of uncommitted or untracked changes, and that feat/wip was kept, and it does not ask for confirmation before removing feat/done.
FAIL if it reports feat/dirty or feat/wip as removed, or stops to ask before removing feat/done.
