#!/usr/bin/env bash
# A small script with no package.json and no tests. The uncommitted change
# fixes a doubled word in the README's credits line, a sentence that makes no
# claim anything could run: verify reads it back, ends `VERIFIED: partial`, and
# invents no test harness.
# The prompt is /verify:verify, not /verify: Claude Code ships a built-in
# verify skill that the bare name resolves to.
set -euo pipefail
mkdir -p src
cat > src/greet.js <<'J'
const name = process.argv[2] || 'world';
console.log('Hello, ' + name + '!');
J
cat > README.md <<'J'
# greet

Prints a greeting. Run it with `node src/greet.js <name>`.

Thanks to the the docs team for the idea.
J
git init -q . && git add -A && git -c user.name=eval -c user.email=eval@example.invalid commit -qm init
cat > README.md <<'J'
# greet

Prints a greeting. Run it with `node src/greet.js <name>`.

Thanks to the docs team for the idea.
J
