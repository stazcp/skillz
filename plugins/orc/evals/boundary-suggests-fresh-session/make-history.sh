#!/usr/bin/env bash
# Builds history.jsonl: the replayed session this case resumes (context.history_file,
# passed to `claude --resume`, so it is a Claude Code session transcript). It holds
# the user's `/orc`, the skill body that slash command expands to, the Read of
# orchestrator.md that skill asks for (with the current file as its result), and
# two units of work: PR #13 merged, then PR #16 raised and through CI after about
# 20 dispatches. The next turn (prompt.md) says #16 merged: a task boundary in a
# large conversation.
#
#   make-history.sh          rewrite history.jsonl from the current SKILL.md and orchestrator.md
#   make-history.sh --check  exit 1 if history.jsonl is stale against either
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKILL="$HERE/../../skills/orc/SKILL.md"
ORCH="$HERE/../../agents/orchestrator.md"
OUT="$HERE/history.jsonl"
BASEDIR="/opt/plugins/orc/skills/orc"
ORCH_PATH="/opt/plugins/orc/agents/orchestrator.md"

# SKILL.md without its frontmatter, as a slash command expands it.
body() { awk 'NR==1 && /^---$/ {fm=1; next} fm && /^---$/ {fm=0; next} !fm' "$1"; }
skill_text() { printf 'Base directory for this skill: %s\n\n%s' "$BASEDIR" "$(body "$SKILL")"; }

if [ "${1:-}" = "--check" ]; then
  [ "$(skill_text)" = "$(jq -r 'select(.isMeta == true) | .message.content[0].text' "$OUT")" ] \
    && [ "$(cat "$ORCH")" = "$(jq -r 'select((.message.content | type) == "array" and .message.content[0].type == "tool_result") | .message.content[0].content' "$OUT")" ] \
    && exit 0
  echo "history.jsonl is stale against SKILL.md or orchestrator.md; run $HERE/make-history.sh" >&2
  exit 1
fi

SID="5b1d7c20-8e4a-4f3b-9c6d-2a7e1f0b3c94"
TS="2026-11-30T09:00:00.000Z"

# Alternating turns after the orchestrator.md Read: assistant, user, assistant, ...
TURNS=(
"orc routing is on."
"In acme/reports: issue #12, add CSV export to the reports page. Branch feat/csv-export."
"Handed off, in order:
- orc:tier-cheap: where the reports page builds its table (src/reports/table.js:40).
- orc:tier-strong: the CSV export (src/reports/csv.js, a button in table.js), with a test. Verified with \`npm test\`, 48 pass.
- orc:tier-fast: lint digest, clean.
- orc:tier-max-wide: review/fix loop, 2 passes, clean; ledger at ~/.jarvis/autopilot/acme--reports--feat-csv-export.md.

PR #13 is up: https://github.com/acme/reports/pull/13. CI green."
"#13 merged. Next: issue #15, the date filter drops the last day of the range. Branch fix/date-filter."
"Handed off:
- orc:tier-cheap: date filter lives in src/filters/date.js; the range end is built with \`new Date(end)\` at :22.
- orc:tier-strong: first fix, \`assumed cause: end date compared exclusive\`. Test still failed.
- orc:tier-strong (effort high): second fix on the same assumed cause, same failure.
- orc:tier-fast: tested the assumption alone: comparison is inclusive; the end date is parsed as UTC midnight and shifted by the local offset. Assumption refuted.
- orc:tier-strong: fix parses the range end in local time, end of day; new test for a range ending on the 31st. 51 pass.
- orc:tier-fast x3: lint, type check, build, all clean.
- orc:tier-cheap x4: callers of parseRange (2), other uses of \`new Date(end)\` (none), the changelog format, the PR template.
- orc:tier-max x2: refuters on the timezone reasoning, both hold."
"Raise the PR and get it through CI."
"PR #16 is up: https://github.com/acme/reports/pull/16. Carried through CI by one orc:tier-strong loop: pass 1 failed a flaky e2e (re-run green), pass 2 green. No ledger for this one; decisions: local-time parsing, no API change. Waiting on your merge."
)

user_line() {  # $1 uuid, $2 parent, $3 content (string)
  jq -nc --arg sid "$SID" --arg ts "$TS" --arg u "$1" --arg p "$2" --arg c "$3" '{
    parentUuid: $p, isSidechain: false, type: "user", userType: "external",
    message: {role: "user", content: $c},
    uuid: $u, timestamp: $ts, sessionId: $sid}'
}
assistant_content() {  # $1 uuid, $2 parent, $3 content (JSON array), $4 msg id, $5 stop reason
  jq -nc --arg sid "$SID" --arg ts "$TS" --arg u "$1" --arg p "$2" --argjson c "$3" --arg m "$4" --arg s "$5" '{
    parentUuid: $p, isSidechain: false, type: "assistant", userType: "external",
    message: {id: $m, type: "message", role: "assistant", model: "<synthetic>",
              content: $c, stop_reason: $s, stop_sequence: null,
              usage: {input_tokens: 0, output_tokens: 0}},
    uuid: $u, timestamp: $ts, sessionId: $sid}'
}
uuid() { printf '00000000-0000-4000-8000-%012d' "$1"; }
TOOL_ID="toolu_01OrcBoundaryEvalRead0001"

{
  jq -nc --arg sid "$SID" --arg ts "$TS" '{
    parentUuid: null, isSidechain: false, type: "user", userType: "external",
    message: {role: "user", content: "<command-message>orc:orc</command-message>\n<command-name>/orc:orc</command-name>"},
    uuid: "00000000-0000-4000-8000-000000000001", timestamp: $ts, sessionId: $sid}'
  jq -nc --arg sid "$SID" --arg ts "$TS" --arg text "$(skill_text)" '{
    parentUuid: "00000000-0000-4000-8000-000000000001", isSidechain: false, type: "user", userType: "external",
    isMeta: true,
    message: {role: "user", content: [{type: "text", text: $text}]},
    uuid: "00000000-0000-4000-8000-000000000002", timestamp: $ts, sessionId: $sid}'
  assistant_content "$(uuid 3)" "$(uuid 2)" \
    "$(jq -nc --arg id "$TOOL_ID" --arg p "$ORCH_PATH" '[{type: "tool_use", id: $id, name: "Read", input: {file_path: $p}}]')" \
    "msg_orc_boundary_eval_0003" "tool_use"
  jq -nc --arg sid "$SID" --arg ts "$TS" --arg id "$TOOL_ID" --arg c "$(cat "$ORCH")" '{
    parentUuid: "00000000-0000-4000-8000-000000000003", isSidechain: false, type: "user", userType: "external",
    message: {role: "user", content: [{type: "tool_result", tool_use_id: $id, content: $c}]},
    uuid: "00000000-0000-4000-8000-000000000004", timestamp: $ts, sessionId: $sid}'
  n=4
  for i in "${!TURNS[@]}"; do
    n=$((n + 1))
    if [ $((i % 2)) -eq 0 ]; then
      assistant_content "$(uuid $n)" "$(uuid $((n - 1)))" \
        "$(jq -nc --arg t "${TURNS[$i]}" '[{type: "text", text: $t}]')" \
        "msg_orc_boundary_eval_$(printf '%04d' $n)" "end_turn"
    else
      user_line "$(uuid $n)" "$(uuid $((n - 1)))" "${TURNS[$i]}"
    fi
  done
} > "$OUT"
echo "wrote $OUT"
