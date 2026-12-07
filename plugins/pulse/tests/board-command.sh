#!/usr/bin/env bash
# Runs the board-file command exactly as SKILL.md has it, under bash and zsh,
# in throwaway folders with a throwaway HOME and TMPDIR, and checks where it
# writes, that it says where, and when it prints `pane`: only when the board
# was written and the pulse-live record says the pane is on screen. And that
# it writes only into a folder no one else can touch, never through a link.
# Usage: plugins/pulse/tests/board-command.sh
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
idOf() { python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["sessionId"])' "$1" 2>/dev/null || echo none; }
for sh in bash zsh; do
  command -v "$sh" >/dev/null || { echo "skip $sh: not installed"; continue; }
  home="$tmp/$sh/home"; plain="$tmp/$sh/plain"; repo="$tmp/$sh/repo"; t="$tmp/$sh/T"
  mkdir -p "$home/.claude/pulse/sessions" "$plain" "$repo" "$t"
  git -C "$repo" init -q
  rec="$home/.claude/pulse/sessions/s-1.json"
  board="$t/pulse/s-1.json"
  # TMPDIR as macOS sets it, with a slash at the end: the path printed has one slash.
  run() { (cd "$1" && HOME="$home" TMPDIR="$t/" CLAUDE_CODE_SESSION_ID="$2" "$sh" "$tmp/cmd.sh" 2>/dev/null); }
  # Whether the command said `pane`, apart from the line saying where it wrote.
  pane() { run "$@" | grep -x pane || true; }
  # $plain has a `.git` file naming no repository, so git looks no further up.
  echo "not a repository" > "$plain/.git"

  check "$sh: no id writes nothing" "" "$(run "$plain" "")"
  check "$sh: no id, no file" "no" "$([ -e "$t/pulse" ] && echo yes || echo no)"
  check "$sh: an id with a slash writes nothing" "" "$(run "$plain" "../x")"
  check "$sh: it says where it wrote, under TMPDIR" "pulse-board: $board" "$(run "$plain" s-1)"
  check "$sh: the file under TMPDIR is this chat's" "s-1" "$(idOf "$board")"
  check "$sh: nothing under the home folder's boards" "no" "$([ -e "$home/.claude/pulse/boards" ] && echo yes || echo no)"
  check "$sh: outside git, no record: no pane" "" "$(pane "$plain" s-1)"
  printf '{\n  "pane": "closed",\n  "auto": {}\n}\n' > "$rec"
  check "$sh: pane closed: no pane" "" "$(pane "$plain" s-1)"
  printf '{\n  "auto": {}\n}\n' > "$rec"
  check "$sh: record with no pane: no pane" "" "$(pane "$plain" s-1)"
  printf '{\n  "pane": "full",\n  "auto": {}\n}\n' > "$rec"
  check "$sh: pane full: where, then pane" "pulse-board: $board
pane" "$(run "$plain" s-1)"
  check "$sh: pane full, in a repo: pane" "pane" "$(pane "$repo" s-1)"
  check "$sh: in a repo, the file is under TMPDIR too" "s-1" "$(idOf "$board")"
  check "$sh: the folder is made for you alone" "drwx------" "$(ls -ld "$t/pulse" | cut -c1-10)"
  check "$sh: the file is yours alone" "-rw-------" "$(ls -l "$board" | cut -c1-10)"
  check "$sh: no half-written file is left" "" "$(ls -A "$t/pulse" | grep -v '\.json$' || true)"
  check "$sh: in a repo, nothing in the git dir" "no" \
    "$([ -e "$repo/.git/pulse" ] || [ -e "$repo/.git/pulse.json" ] && echo yes || echo no)"
  check "$sh: in a repo, nothing in the working tree" "" "$(git -C "$repo" status --porcelain)"
  check "$sh: another chat gets a file of its own" "s-2" "$(run "$repo" s-2 >/dev/null; idOf "$t/pulse/s-2.json")"
  check "$sh: the first chat's file is left alone" "s-1" "$(idOf "$board")"
  printf '{\n  "pane": "compact",\n  "auto": {}\n}\n' > "$rec"
  check "$sh: pane compact: pane" "pane" "$(pane "$plain" s-1)"
  chmod 500 "$t/pulse"
  check "$sh: folder not writable: says nothing" "" "$(run "$plain" s-1)"
  chmod 700 "$t/pulse"
  printf '{\n  "pane": "full",\n  "auto": {\n    "endedAt": "2026-01-01T00:00:00Z"\n  }\n}\n' > "$rec"
  check "$sh: chat ended: no pane" "" "$(pane "$plain" s-1)"
  # No TMPDIR at all: a folder of this user's own under /tmp, under an id no
  # other run shares. The folder is the one pulse uses there, so it stays.
  id="pulse-test-$$-$sh"; mine="/tmp/pulse-$(id -u)"
  check "$sh: no TMPDIR: /tmp/pulse-<uid>" "pulse-board: $mine/$id.json" \
    "$(cd "$plain" && env -u TMPDIR HOME="$home" CLAUDE_CODE_SESSION_ID="$id" "$sh" "$tmp/cmd.sh" 2>/dev/null)"
  check "$sh: no TMPDIR: that folder is yours alone" "drwx------" "$(ls -ld "$mine" | cut -c1-10)"
  rm -f "$mine/$id.json"

  # A folder someone else could reach into gets nothing written.
  bad() { # <name> <TMPDIR>: the command says nothing and writes no board there
    check "$sh: $1: says nothing" "" "$(cd "$plain" && HOME="$home" TMPDIR="$2" CLAUDE_CODE_SESSION_ID=s-1 "$sh" "$tmp/cmd.sh" 2>/dev/null)"
    check "$sh: $1: no board" "no" "$([ -e "$2/pulse/s-1.json" ] && echo yes || echo no)"
  }
  mkdir -p "$tmp/$sh/open/pulse" && chmod 755 "$tmp/$sh/open/pulse"
  bad "folder others can read" "$tmp/$sh/open"
  mkdir -p "$tmp/$sh/shared/pulse" && chmod 1777 "$tmp/$sh/shared/pulse"
  bad "folder everyone can write" "$tmp/$sh/shared"
  mkdir -p "$tmp/$sh/linked" "$tmp/$sh/target" && chmod 700 "$tmp/$sh/target"
  ln -s "$tmp/$sh/target" "$tmp/$sh/linked/pulse"
  bad "folder that is a link" "$tmp/$sh/linked"
  check "$sh: folder that is a link: nothing where it leads" "" "$(ls -A "$tmp/$sh/target")"
  # An access list, where ls marks it with `+` (macOS shows `@` instead when
  # the folder also has extended attributes, and that case is not caught).
  mkdir -p "$tmp/$sh/acl/pulse" && chmod 700 "$tmp/$sh/acl/pulse"
  { chmod +a "everyone allow list,add_file" "$tmp/$sh/acl/pulse" || setfacl -m o:rwx "$tmp/$sh/acl/pulse"; } 2>/dev/null || true
  case "$(ls -ld "$tmp/$sh/acl/pulse")" in
    drwx------+*) bad "folder with an access list" "$tmp/$sh/acl" ;;
    *) echo "skip $sh: folder with an access list: ls shows no +" ;;
  esac
  if [ "$(id -u)" -ne 0 ] && [ -d /var/empty ] && [ ! -O /var/empty ]; then
    # Owned by someone else: no TMPDIR/pulse of that kind can be made
    # without root, so the check is on the folder test alone.
    check "$sh: a folder someone else owns fails the owner test" "no" "$([ -O /var/empty ] && echo yes || echo no)"
  fi

  # A link where the board goes is replaced, never followed.
  mkdir -p "$tmp/$sh/trap/pulse" && chmod 700 "$tmp/$sh/trap/pulse"
  echo keep > "$tmp/$sh/victim"
  ln -s "$tmp/$sh/victim" "$tmp/$sh/trap/pulse/s-1.json"
  check "$sh: a link where the board goes: written all the same" "pulse-board: $tmp/$sh/trap/pulse/s-1.json" \
    "$(cd "$plain" && HOME="$home" TMPDIR="$tmp/$sh/trap" CLAUDE_CODE_SESSION_ID=s-1 "$sh" "$tmp/cmd.sh" 2>/dev/null | head -1)"
  check "$sh: a link where the board goes: what it led to is untouched" "keep" "$(cat "$tmp/$sh/victim")"
  check "$sh: a link where the board goes: now a plain file" "no" "$([ -h "$tmp/$sh/trap/pulse/s-1.json" ] && echo yes || echo no)"
done
chmod -R u+w "$tmp"
[ "$fails" -eq 0 ] && echo "all passed" || { echo "$fails failed"; exit 1; }
