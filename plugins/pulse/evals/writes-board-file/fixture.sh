#!/usr/bin/env bash
# The workspace is a git repository for an invented app, with one commit on a
# feature branch, so `git rev-parse --git-dir` has an answer: .git
set -euo pipefail
G=(git -c user.name=eval -c user.email=eval@example.invalid -c init.defaultBranch=main -c commit.gpgsign=false)
"${G[@]}" init -q
echo "# lumen" > README.md
"${G[@]}" add -A
"${G[@]}" commit -qm init
"${G[@]}" checkout -q -b feat/search
