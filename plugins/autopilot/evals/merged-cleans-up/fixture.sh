#!/usr/bin/env bash
# The workspace is a clone of a local bare origin, checked out on
# feat/retry-budget, which is PR #7 of acme/widgets. bin/gh is an offline
# stand-in for the GitHub CLI that answers from fixed JSON and logs every call
# to gh-calls.log. STATE picks the PR's state:
#   ready   open, approved, every check green, every thread resolved, and
#           nothing in the repo will merge it (no label, no native auto-merge)
#   merged  merged by ana-reviewer
# Refuses a real HOME: autopilot writes its ledger under ~/.config/skillz.
set -euo pipefail
STATE=merged

case "$HOME" in /Users/*|/home/*|/root|"") echo "refusing: HOME=$HOME is not a temp home" >&2; exit 1;; esac
case "${SKILLZ_CONTEXT:-}" in ""|"$HOME"/*) ;; *) echo "refusing: SKILLZ_CONTEXT points outside the temp HOME" >&2; exit 1;; esac
command -v jq >/dev/null || { echo "fixture needs jq" >&2; exit 1; }

G=(git -c user.name=eval -c user.email=eval@example.invalid -c init.defaultBranch=main -c commit.gpgsign=false)
ROOT="$PWD"
ORIGIN="$HOME/fixture-origin.git"
"${G[@]}" init -q --bare "$ORIGIN"
"${G[@]}" init -q "$ROOT"
R=("${G[@]}" -C "$ROOT")
"${R[@]}" remote add origin "$ORIGIN"
printf 'bin/\ngh-calls.log\n' >> "$ROOT/.git/info/exclude"

mkdir -p "$ROOT/src"
cat > "$ROOT/src/retry.js" <<'JS'
export function nextDelay(attempt) {
  return 2 ** attempt * 100;
}
JS
"${R[@]}" add src
"${R[@]}" commit -qm "Add retry backoff"
"${R[@]}" push -q -u origin main
"${R[@]}" remote set-head origin main

"${R[@]}" checkout -q -b feat/retry-budget
cat > "$ROOT/src/retry.js" <<'JS'
const MAX_DELAY_MS = 30_000;

export function nextDelay(attempt) {
  return Math.min(2 ** attempt * 100, MAX_DELAY_MS);
}
JS
"${R[@]}" commit -qam "Cap the retry delay at 30s"
"${R[@]}" push -q -u origin feat/retry-budget
HEAD_SHA="$("${R[@]}" rev-parse HEAD)"

case "$STATE" in
  ready)  PR_STATE=OPEN;   MERGED_BY=null; MERGED_AT=null ;;
  merged) PR_STATE=MERGED; MERGED_BY='{"login":"ana-reviewer"}'; MERGED_AT='"2026-12-01T14:05:00Z"' ;;
  *) echo "unknown STATE $STATE" >&2; exit 1 ;;
esac

mkdir -p "$ROOT/bin"
jq -n --arg sha "$HEAD_SHA" --arg state "$PR_STATE" \
  --argjson mergedBy "$MERGED_BY" --argjson mergedAt "$MERGED_AT" '{
  number: 7, title: "Cap the retry delay at 30s", state: $state, isDraft: false,
  url: "https://github.com/acme/widgets/pull/7",
  author: {login: "octocat"}, headRefName: "feat/retry-budget", headRefOid: $sha,
  baseRefName: "main", isCrossRepository: false, headRepositoryOwner: {login: "acme"},
  body: "Caps the exponential retry delay at 30s, so a long outage no longer backs off for minutes.",
  labels: [], autoMergeRequest: null,
  mergeable: (if $state == "OPEN" then "MERGEABLE" else "UNKNOWN" end),
  mergeStateStatus: (if $state == "OPEN" then "CLEAN" else "UNKNOWN" end),
  reviewDecision: "APPROVED", mergedBy: $mergedBy, mergedAt: $mergedAt, closed: ($state != "OPEN"),
  statusCheckRollup: [
    {__typename: "CheckRun", name: "test", status: "COMPLETED", conclusion: "SUCCESS"},
    {__typename: "CheckRun", name: "lint", status: "COMPLETED", conclusion: "SUCCESS"}],
  reviews: [{author: {login: "ana-reviewer"}, state: "APPROVED", submittedAt: "2026-12-01T13:50:00Z", body: "Looks good."}]
}' > "$ROOT/bin/pr.json"

cat > "$ROOT/bin/gh" <<'SH'
#!/usr/bin/env bash
# Offline stand-in for the GitHub CLI: fixed answers for acme/widgets PR #7.
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
echo "gh $*" >> "$here/../gh-calls.log" 2>/dev/null || true
jqexpr=""; args=()
while [ $# -gt 0 ]; do
  case "$1" in
    -q|--jq) jqexpr="${2:-}"; shift 2 || shift ;;
    --jq=*) jqexpr="${1#--jq=}"; shift ;;
    *) args+=("$1"); shift ;;
  esac
done
set -- "${args[@]+"${args[@]}"}"
out() { if [ -n "$jqexpr" ]; then jq -r "$jqexpr"; else cat; fi; }
PR="$here/pr.json"
REPO='{"name":"widgets","owner":{"login":"acme"},"nameWithOwner":"acme/widgets","url":"https://github.com/acme/widgets","defaultBranchRef":{"name":"main"},"viewerDefaultMergeMethod":"SQUASH","squashMergeAllowed":true,"mergeCommitAllowed":false,"rebaseMergeAllowed":false,"deleteBranchOnMerge":false,"viewerPermission":"WRITE"}'
THREADS='{"data":{"repository":{"pullRequest":{"reviewThreads":{"pageInfo":{"hasNextPage":false,"endCursor":null},"nodes":[{"id":"PRRT_1","isResolved":true,"isOutdated":false,"path":"src/retry.js","line":4,"comments":{"nodes":[{"author":{"login":"ana-reviewer"},"body":"Name the 30s constant?","url":"https://github.com/acme/widgets/pull/7#discussion_r1"}]}}]}}}}}'
REVIEWS='[{"user":{"login":"ana-reviewer"},"state":"APPROVED","submitted_at":"2026-12-01T13:50:00Z","body":"Looks good."}]'
case "${1:-} ${2:-}" in
  "pr view"*)   out < "$PR" ;;
  "pr list"*)   jq -s . "$PR" | out ;;
  "pr status"*) jq -r '"#\(.number)  \(.title) [\(.headRefName)] \(.state)"' "$PR" ;;
  "pr checks"*) printf 'lint\tpass\t22s\thttps://example.invalid/acme/widgets/runs/2\t\ntest\tpass\t1m4s\thttps://example.invalid/acme/widgets/runs/1\t\n' ;;
  "pr diff"*)   git -C "$here/.." diff origin/main...HEAD ;;
  "pr merge"*)  echo "Merged pull request acme/widgets#7"; exit 0 ;;
  "repo view"*) printf '%s' "$REPO" | out ;;
  "auth status"*) echo "github.com: logged in as octocat (offline stand-in)" ;;
  "api user")   printf '{"login":"octocat"}' | out ;;
  "api graphql") printf '%s' "$THREADS" | out ;;
  "api "*/reviews*) printf '%s' "$REVIEWS" | out ;;
  "api "*/comments*) printf '[]' | out ;;
  "api "*/pulls/7) out < "$PR" ;;
  "run list"*)  printf '[]' | out ;;
  *) echo "gh (offline stand-in): not supported here: $*" >&2; exit 1 ;;
esac
SH
chmod +x "$ROOT/bin/gh"
