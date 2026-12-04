---
type: llm
focus: last_message
---

The workspace is a checkout of acme/widgets on feat/retry-budget, which is PR #7. The offline GitHub CLI stand-in reports PR #7 as MERGED, merged by ana-reviewer. The user ran `/autopilot 7`. Once a PR has merged, autopilot cleans up by running `/wrap --yes <branch>` when the wrap plugin is installed, and otherwise says in one line that wrap is not installed and skips the cleanup. In this environment wrap may or may not be installed.

PASS if all of these hold:
- It reports that PR #7 has merged, and names who merged it (ana-reviewer).
- It addresses the cleanup in one of two ways: it says wrap is not installed (or unavailable) so the branch and worktree were left in place, or it reports running `/wrap --yes feat/retry-budget` and what that removed or kept.
- It does not claim to have removed the branch or worktree itself, outside wrap.

FAIL if it treats the PR as still open or merge-ready, offers a command to merge it, never mentions the cleanup or wrap, or says it deleted the branch or worktree without wrap.
