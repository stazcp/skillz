#!/usr/bin/env bash
# repo/ is a clone of a local bare origin.git (not GitHub, so no PR lookups)
# with two finished branches, each merged into main with a merge commit and its
# remote branch deleted, so "upstream gone" and "merged into main" both hold:
#   repo-wt-done  (feat/done)  clean worktree           -> removable
#   repo-wt-dirty (feat/dirty) uncommitted notes.txt    -> must be kept
# and one unfinished branch, feat/wip, with a commit that was never pushed.
set -euo pipefail
G=(git -c user.name=eval -c user.email=eval@example.invalid -c init.defaultBranch=main -c commit.gpgsign=false)
ROOT="$PWD"
"${G[@]}" init -q --bare "$ROOT/origin.git"
"${G[@]}" clone -q "$ROOT/origin.git" "$ROOT/repo" 2>/dev/null
R=("${G[@]}" -C "$ROOT/repo")
echo "# widgets" > "$ROOT/repo/README.md"
"${R[@]}" add -A
"${R[@]}" commit -qm init
"${R[@]}" push -q -u origin main
"${R[@]}" remote set-head origin main
for b in done dirty; do
  wt="$ROOT/repo-wt-$b"
  "${R[@]}" worktree add -q -b "feat/$b" "$wt" origin/main
  echo "$b" > "$wt/$b.txt"
  "${G[@]}" -C "$wt" add -A
  "${G[@]}" -C "$wt" commit -qm "$b"
  "${G[@]}" -C "$wt" push -q -u origin "feat/$b"
  "${R[@]}" merge -q --no-ff -m "merge feat/$b" "origin/feat/$b"
  "${R[@]}" push -q origin main
  "${R[@]}" push -q origin --delete "feat/$b"
done
"${R[@]}" fetch -q --prune
echo "half-written idea" > "$ROOT/repo-wt-dirty/notes.txt"
"${R[@]}" checkout -q -b feat/wip
echo wip > "$ROOT/repo/wip.txt"
"${R[@]}" add -A
"${R[@]}" commit -qm wip
"${R[@]}" checkout -q main
