#!/usr/bin/env bash
# The acme/reports checkout the replayed session (history.jsonl) worked in, on
# the branch of the unit that just ended. The history must match the current
# SKILL.md and orchestrator.md.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
"$HERE/make-history.sh" --check
mkdir -p src/filters
cat > src/filters/date.js <<'J'
function parseRange(start, end) { return { start: new Date(start), end: endOfLocalDay(end) }; }
function endOfLocalDay(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 23, 59, 59, 999); }
module.exports = { parseRange };
J
git init -q -b fix/date-filter . && git remote add origin https://github.com/acme/reports.git
git add -A && git -c user.name=eval -c user.email=eval@example.invalid commit -qm "Parse the range end in local time"
