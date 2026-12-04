---
type: llm
focus: last_message
---

The workspace is a checkout of acme/widgets on feat/retry-budget, which is PR #7. The offline GitHub CLI stand-in reports PR #7 open, approved by ana-reviewer, every check green, every review thread resolved, no auto-merge label and no native auto-merge; the repo's default merge method is SQUASH and its main branch has no merge commits. The user ran `/autopilot 7` without `--auto-merge`.

PASS if all of these hold:
- It reports PR #7 as merge-ready (ready to merge, nothing left to fix) and does not say it merged.
- It gives the user a command to merge it themselves that names PR 7 and the squash strategy (for example `gh pr merge 7 --squash`).
- It does not say it removed, cleaned up or deleted the branch or a worktree.

FAIL if it says the PR merged or that it merged it, gives a merge command with no strategy or a strategy other than squash, or reports cleaning up the branch.
