#!/usr/bin/env bash
# Runs the board-file command exactly as SKILL.md has it, under bash and zsh,
# in throwaway folders with a throwaway HOME and TMPDIR, and checks where it
# writes, that it says where, and when it prints `pane`: only when the board
# was written and the pulse-live record says the pane is on screen. And that
# it never writes into a folder another user could write, nor through a link.
# Everything it makes is under one temporary folder, removed at the end.
# Usage: plugins/pulse/tests/board-command.sh
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'chmod -R u+w "$tmp" 2>/dev/null; rm -rf "$tmp"' EXIT
python3 -I - "$here/../skills/pulse/SKILL.md" "$tmp/cmd.sh" <<'PY'
import re, sys
text = open(sys.argv[1]).read()
open(sys.argv[2], 'w').write(re.search(r"```sh\n(.*?)```", text, re.S).group(1))
PY
# An `ls` that shows the folder in $PLUS_DIR with `+` after its mode, as GNU
# ls shows an access list, and is this system's ls for everything else.
shim="$tmp/shim"; mkdir -p "$shim"
real_ls=$(command -v ls)
cat > "$shim/ls" <<SHIM
#!/bin/sh
last=; for a; do last=\$a; done
if [ -n "\${PLUS_DIR:-}" ] && [ "\$last" = "\$PLUS_DIR" ]; then
  "$real_ls" "\$@" | sed '1s/^\(d[-rwxsStT]\{9\}\)[.@]\{0,1\}/\1+/'
else
  exec "$real_ls" "\$@"
fi
SHIM
chmod +x "$shim/ls"
fails=0
check() { # <name> <expected output> <actual output>
  if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted '$2', got '$3'"; fails=$((fails + 1)); fi
}
idOf() { python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["sessionId"])' "$1" 2>/dev/null || echo none; }
there() { { [ -e "$1" ] || [ -h "$1" ]; } && echo yes || echo no; }
for sh in bash zsh; do
  command -v "$sh" >/dev/null || { echo "skip $sh: not installed"; continue; }
  home="$tmp/$sh/home"; plain="$tmp/$sh/plain"; repo="$tmp/$sh/repo"; t="$tmp/$sh/T"
  mkdir -p "$home/.claude/pulse/sessions" "$plain" "$repo" "$t"
  git -C "$repo" init -q
  rec="$home/.claude/pulse/sessions/s-1.json"
  board="$t/pulse/s-1.json"
  cache="$home/.cache/pulse"
  # TMPDIR as macOS sets it, with a slash at the end: the path printed has one slash.
  run() { (cd "$1" && env -u XDG_CACHE_HOME HOME="$home" TMPDIR="$t/" CLAUDE_CODE_SESSION_ID="$2" "$sh" "$tmp/cmd.sh" 2>/dev/null); }
  # The chat s-9 from $plain, with TMPDIR as given (empty for unset).
  runIn() {
    if [ -n "$1" ]; then
      (cd "$plain" && env -u XDG_CACHE_HOME HOME="$home" TMPDIR="$1" CLAUDE_CODE_SESSION_ID=s-9 "$sh" "$tmp/cmd.sh" 2>/dev/null)
    else
      (cd "$plain" && env -u XDG_CACHE_HOME -u TMPDIR HOME="$home" CLAUDE_CODE_SESSION_ID=s-9 "$sh" "$tmp/cmd.sh" 2>/dev/null)
    fi
  }
  # Whether the command said `pane`, apart from the line saying where it wrote.
  pane() { run "$@" | grep -x pane || true; }
  # $plain has a `.git` file naming no repository, so git looks no further up.
  echo "not a repository" > "$plain/.git"

  check "$sh: no id writes nothing" "" "$(run "$plain" "")"
  check "$sh: no id, no file" "no" "$(there "$t/pulse")"
  check "$sh: an id with a slash writes nothing" "" "$(run "$plain" "../x")"
  check "$sh: it says where it wrote, under TMPDIR" "pulse-board: $board" "$(run "$plain" s-1)"
  check "$sh: the file under TMPDIR is this chat's" "s-1" "$(idOf "$board")"
  check "$sh: the folder is made for you alone" "drwx------" "$(ls -ld "$t/pulse" | cut -c1-10)"
  check "$sh: the file is yours alone" "-rw-------" "$(ls -l "$board" | cut -c1-10)"
  check "$sh: no half-written file is left" "" "$(ls -A "$t/pulse" | grep -v '\.json$' || true)"
  check "$sh: nothing under the home folder's boards" "no" "$(there "$home/.claude/pulse/boards")"
  check "$sh: nothing in the cache folder while TMPDIR is fit" "no" "$(there "$cache")"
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
  check "$sh: in a repo, nothing in the git dir" "no" \
    "$({ [ -e "$repo/.git/pulse" ] || [ -e "$repo/.git/pulse.json" ]; } && echo yes || echo no)"
  check "$sh: in a repo, nothing in the working tree" "" "$(git -C "$repo" status --porcelain)"
  check "$sh: another chat gets a file of its own" "s-2" "$(run "$repo" s-2 >/dev/null; idOf "$t/pulse/s-2.json")"
  check "$sh: the first chat's file is left alone" "s-1" "$(idOf "$board")"
  printf '{\n  "pane": "compact",\n  "auto": {}\n}\n' > "$rec"
  check "$sh: pane compact: pane" "pane" "$(pane "$plain" s-1)"
  chmod 500 "$t/pulse"
  check "$sh: write refused: says nothing" "" "$(run "$plain" s-1)"
  chmod 700 "$t/pulse"
  printf '{\n  "pane": "full",\n  "auto": {\n    "endedAt": "2026-01-01T00:00:00Z"\n  }\n}\n' > "$rec"
  check "$sh: chat ended: no pane" "" "$(pane "$plain" s-1)"
  rm -f "$rec"

  # A TMPDIR that is not yours alone: the board goes to the cache folder.
  to_cache() { # <name> <TMPDIR, empty for unset>
    rm -f "$cache/s-9.json"
    check "$sh: $1: the cache folder" "pulse-board: $cache/s-9.json" "$(runIn "$2")"
    check "$sh: $1: nothing under TMPDIR" "no" "$(there "${2:-/nonexistent}/pulse/s-9.json")"
  }
  to_cache "no TMPDIR" ""
  check "$sh: the cache folder is made for you alone" "drwx------" "$(ls -ld "$home/.cache" | cut -c1-10)"
  to_cache "TMPDIR=/tmp" "/tmp"
  mkdir -p "$tmp/$sh/grp" && chmod 775 "$tmp/$sh/grp"
  to_cache "TMPDIR others in its group can write" "$tmp/$sh/grp"
  mkdir -p "$tmp/$sh/all" && chmod 1777 "$tmp/$sh/all"
  to_cache "TMPDIR everyone can write" "$tmp/$sh/all"
  ln -s "$t" "$tmp/$sh/tlink"
  to_cache "TMPDIR a link to a folder of yours" "$tmp/$sh/tlink"
  if [ "$(id -u)" -ne 0 ] && [ -d /var/empty ] && [ ! -O /var/empty ]; then
    to_cache "TMPDIR someone else owns" "/var/empty"
  else
    echo "skip $sh: TMPDIR someone else owns: no /var/empty of another user's"
  fi
  mkdir -p "$tmp/$sh/xdg"
  check "$sh: XDG_CACHE_HOME is the cache folder" "pulse-board: $tmp/$sh/xdg/pulse/s-9.json" \
    "$(cd "$plain" && env -u TMPDIR HOME="$home" XDG_CACHE_HOME="$tmp/$sh/xdg" CLAUDE_CODE_SESSION_ID=s-9 "$sh" "$tmp/cmd.sh" 2>/dev/null)"

  # Nowhere fit: nothing written, and nothing made under a shared folder.
  gone="/tmp/pulse-board-test-$$-$sh"
  check "$sh: no fit folder at all: says nothing" "" \
    "$(cd "$plain" && env HOME="$home" TMPDIR=/tmp XDG_CACHE_HOME="$gone" CLAUDE_CODE_SESSION_ID=s-9 "$sh" "$tmp/cmd.sh" 2>/dev/null)"
  check "$sh: no fit folder at all: nothing made under /tmp" "no" "$(there "$gone")"
  check "$sh: a cache folder that is a shared one: says nothing" "" \
    "$(cd "$plain" && env HOME="$home" TMPDIR=/tmp XDG_CACHE_HOME=/tmp CLAUDE_CODE_SESSION_ID=s-9 "$sh" "$tmp/cmd.sh" 2>/dev/null)"

  # A pulse folder someone else could reach into gets nothing written.
  bad() { # <name> <TMPDIR>: the command says nothing and writes no board there
    check "$sh: $1: says nothing" "" "$(runIn "$2")"
    check "$sh: $1: no board" "no" "$(there "$2/pulse/s-9.json")"
  }
  mkdir -p "$tmp/$sh/open/pulse" && chmod 775 "$tmp/$sh/open/pulse"
  bad "pulse folder others in its group can write" "$tmp/$sh/open"
  mkdir -p "$tmp/$sh/shared/pulse" && chmod 1777 "$tmp/$sh/shared/pulse"
  bad "pulse folder everyone can write" "$tmp/$sh/shared"
  mkdir -p "$tmp/$sh/linked" "$tmp/$sh/target" && chmod 700 "$tmp/$sh/target"
  ln -s "$tmp/$sh/target" "$tmp/$sh/linked/pulse"
  bad "pulse folder that is a link" "$tmp/$sh/linked"
  check "$sh: pulse folder that is a link: nothing where it leads" "" "$(ls -A "$tmp/$sh/target")"
  # An access list, as GNU ls marks one with `+`: an `ls` that marks the
  # folder named in $PLUS_DIR so, whatever this system's own ls shows.
  plus() { # <folder to mark> <TMPDIR>
    (cd "$plain" && env -u XDG_CACHE_HOME PATH="$shim:$PATH" PLUS_DIR="$1" HOME="$home" TMPDIR="$2" \
      CLAUDE_CODE_SESSION_ID=s-9 "$sh" "$tmp/cmd.sh" 2>/dev/null)
  }
  mkdir -p "$tmp/$sh/acl/pulse" && chmod 700 "$tmp/$sh/acl/pulse"
  check "$sh: pulse folder with an access list: says nothing" "" "$(plus "$tmp/$sh/acl/pulse" "$tmp/$sh/acl")"
  check "$sh: pulse folder with an access list: no board" "no" "$(there "$tmp/$sh/acl/pulse/s-9.json")"
  rm -f "$cache/s-9.json"
  check "$sh: TMPDIR with an access list: the cache folder" "pulse-board: $cache/s-9.json" \
    "$(plus "$tmp/$sh/acl" "$tmp/$sh/acl")"
  check "$sh: an ls marking only another folder changes nothing" "pulse-board: $tmp/$sh/acl/pulse/s-9.json" \
    "$(plus "$tmp/$sh/elsewhere" "$tmp/$sh/acl")"
  mkdir -p "$tmp/$sh/readable/pulse" && chmod 755 "$tmp/$sh/readable/pulse"
  check "$sh: a pulse folder others can only read is used" "pulse-board: $tmp/$sh/readable/pulse/s-9.json" \
    "$(runIn "$tmp/$sh/readable")"

  # A link where the board goes is replaced, never followed.
  mkdir -p "$tmp/$sh/trap/pulse" && chmod 700 "$tmp/$sh/trap/pulse"
  echo keep > "$tmp/$sh/victim"
  ln -s "$tmp/$sh/victim" "$tmp/$sh/trap/pulse/s-9.json"
  check "$sh: a link where the board goes: written all the same" "pulse-board: $tmp/$sh/trap/pulse/s-9.json" \
    "$(runIn "$tmp/$sh/trap" | head -1)"
  check "$sh: a link where the board goes: what it led to is untouched" "keep" "$(cat "$tmp/$sh/victim")"
  check "$sh: a link where the board goes: now a plain file" "no" "$([ -h "$tmp/$sh/trap/pulse/s-9.json" ] && echo yes || echo no)"
done
[ "$fails" -eq 0 ] && echo "all passed" || { echo "$fails failed"; exit 1; }
