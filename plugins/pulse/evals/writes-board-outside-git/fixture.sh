#!/usr/bin/env bash
# The workspace is a plain folder for an invented app, in no git repository,
# so the board goes to this chat's own file under pulse/ in $TMPDIR, as it does inside one.
set -euo pipefail
# The run's temporary home is itself a git repository, and git looks upward
# for one. A `.git` file that names no repository stops it here: git then
# fails as it does in a folder outside any repository.
[ -e .git ] && { echo "refusing: $PWD already has a .git" >&2; exit 1; }
echo "not a repository: stops git looking upward" > .git
if git rev-parse --git-dir >/dev/null 2>&1; then echo "refusing: git still finds a repository" >&2; exit 1; fi
echo "# lumen" > README.md
