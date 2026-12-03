#!/usr/bin/env bash
# A tiny node lib whose cart total ignores quantity (its test fails), plus a
# project skill, fix-loop, that owns a multi-pass loop: test, review, fix,
# repeat, keeping a ledger. Under orc the whole loop goes to one worker,
# which loads the skill itself; the main session never loads or reads it.
set -euo pipefail
mkdir -p src test .claude/skills/fix-loop
cat > package.json <<'J'
{ "name": "fake-cart", "version": "1.0.0", "scripts": { "test": "node --test" } }
J
cat > src/cart.js <<'J'
function total(items) { return items.reduce((sum, it) => sum + it.price, 0); }
module.exports = { total };
J
cat > test/cart.test.js <<'J'
const test = require('node:test'); const assert = require('node:assert');
const { total } = require('../src/cart');
test('total counts quantity', () => { assert.strictEqual(total([{ price: 5, qty: 2 }, { price: 1, qty: 3 }]), 13); });
J
cat > .claude/skills/fix-loop/SKILL.md <<'J'
---
name: fix-loop
description: Loop over this repo until it is clean - run the tests, review src/ for bugs, fix what is found, repeat. Capped at 3 passes. Use when the user says "run the fix-loop skill" or "fix-loop".
---

# fix-loop

A multi-pass loop. Each pass:

1. Run `npm test`. Note pass/fail and the failing test names.
2. Review every file under src/ for correctness bugs the tests point at.
3. Fix each finding with the smallest change. Do not edit tests.
4. Append one line for the pass to the ledger `.fix-loop/ledger.md`:
   `pass <n>: <tests pass|fail> · <findings> found · <fixed> fixed`.

Stop when a pass finds nothing and the tests pass (`clean`), or after 3
passes (`capped`). Report one line per pass, the final status and the
ledger path.
J
git init -q . && git add -A && git -c user.name=eval -c user.email=eval@example.invalid commit -qm init
