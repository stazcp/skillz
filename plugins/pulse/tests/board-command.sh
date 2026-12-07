#!/usr/bin/env bash
# Runs the board-file command exactly as SKILL.md has it, under bash and zsh,
# in throwaway folders with a throwaway HOME, and checks where it writes and
# when it prints `pane`: only when the board was written and the pulse-live
# record says the pane is on screen. Usage: plugins/pulse/tests/board-command.sh
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
python3 -I - "$here/../skills/pulse/SKILL.md" "$tmp/cmd.sh" <<'PY'
import re, sys
text = open(sys.argv[1]).read()
open(sys.argv[2], 'w').write(re.search(r"```sh\n(.*?)```", text, re.S).group(1))
PY
fails=0
check() { # <name> <expected output> <actual output>
  if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted '$2', got '$3'"; fails=$((fails + 1)); fi
}
for sh in bash zsh; do
  command -v "$sh" >/dev/null || { echo "skip $sh: not installed"; continue; }
  home="$tmp/$sh/home"; plain="$tmp/$sh/plain"; repo="$tmp/$sh/repo"
  mkdir -p "$home/.claude/pulse/sessions" "$plain" "$repo"
  git -C "$repo" init -q
  rec="$home/.claude/pulse/sessions/s-1.json"
  run() { (cd "$1" && HOME="$home" CLAUDE_CODE_SESSION_ID="$2" "$sh" "$tmp/cmd.sh" 2>/dev/null); }
  # $plain has a `.git` file naming no repository, so git looks no further up.
  echo "not a repository" > "$plain/.git"

  check "$sh: no id writes nothing" "" "$(run "$plain" "")"
  check "$sh: no id, no file" "no" "$([ -e "$home/.claude/pulse/boards" ] && echo yes || echo no)"
  check "$sh: an id with a slash writes nothing" "" "$(run "$plain" "../x")"
  check "$sh: outside git, no record: no pane" "" "$(run "$plain" s-1)"
  check "$sh: outside git, the file is this chat's" "s-1" \
    "$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["sessionId"])' "$home/.claude/pulse/boards/s-1.json")"
  printf '{\n  "pane": "closed",\n  "auto": {}\n}\n' > "$rec"
  check "$sh: pane closed: no pane" "" "$(run "$plain" s-1)"
  printf '{\n  "auto": {}\n}\n' > "$rec"
  check "$sh: record with no pane: no pane" "" "$(run "$plain" s-1)"
  printf '{\n  "pane": "full",\n  "auto": {}\n}\n' > "$rec"
  check "$sh: pane full: pane" "pane" "$(run "$plain" s-1)"
  check "$sh: pane full, in a repo: pane" "pane" "$(run "$repo" s-1)"
  check "$sh: in a repo, the file is this chat's own in the git dir" "yes" "$([ -f "$repo/.git/pulse/s-1.json" ] && echo yes || echo no)"
  check "$sh: in a repo, nothing in the shared old place" "no" "$([ -e "$repo/.git/pulse.json" ] && echo yes || echo no)"
  check "$sh: in a repo, another chat gets a file of its own" "s-2" \
    "$(run "$repo" s-2 >/dev/null; python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["sessionId"])' "$repo/.git/pulse/s-2.json")"
  check "$sh: in a repo, the first chat's file is left alone" "s-1" \
    "$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["sessionId"])' "$repo/.git/pulse/s-1.json")"
  check "$sh: in a repo, no id writes nothing" "" "$(rm -rf "$repo/.git/pulse"; run "$repo" ""; ls "$repo/.git/pulse" 2>/dev/null)"
  run "$repo" s-1 >/dev/null
  printf '{\n  "pane": "compact",\n  "auto": {}\n}\n' > "$rec"
  check "$sh: pane compact: pane" "pane" "$(run "$plain" s-1)"
  chmod 400 "$home/.claude/pulse/boards/s-1.json" "$repo/.git/pulse/s-1.json"
  check "$sh: write refused outside git: no pane" "" "$(run "$plain" s-1)"
  check "$sh: write refused in a repo: no pane" "" "$(run "$repo" s-1)"
  chmod 600 "$home/.claude/pulse/boards/s-1.json" "$repo/.git/pulse/s-1.json"
  printf '{\n  "pane": "full",\n  "auto": {\n    "endedAt": "2026-01-01T00:00:00Z"\n  }\n}\n' > "$rec"
  check "$sh: chat ended: no pane" "" "$(run "$plain" s-1)"
done
chmod -R u+w "$tmp"
[ "$fails" -eq 0 ] && echo "all passed" || { echo "$fails failed"; exit 1; }
