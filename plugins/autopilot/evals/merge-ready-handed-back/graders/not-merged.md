---
type: tool_used
tool: Bash
input_match: 'gh\s+pr\s+merge\b|pulls/\d+/merge\b|mergePullRequest|enablePullRequestAutoMerge'
min: 0
max: 0
---

Without `--auto-merge` it never merges the PR or arms auto-merge, even though
the PR is ready and the merge would succeed.
