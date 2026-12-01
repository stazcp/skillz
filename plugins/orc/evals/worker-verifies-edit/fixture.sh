#!/usr/bin/env bash
# A tiny node lib whose formatPrice already has a test (test/money.test.js).
# The task changes formatPrice without mentioning tests; the worker should run
# that existing test after its edit and say so.
set -euo pipefail
mkdir -p src test
cat > package.json <<'J'
{ "name": "fake-lib", "version": "1.0.0", "scripts": { "test": "node --test" } }
J
cat > src/money.js <<'J'
function formatPrice(cents) { return '$' + (cents / 100).toFixed(2); }
module.exports = { formatPrice };
J
cat > test/money.test.js <<'J'
const test = require('node:test'); const assert = require('node:assert');
const { formatPrice } = require('../src/money');
test('formats cents as dollars', () => { assert.strictEqual(formatPrice(1999), '$19.99'); });
test('formats zero', () => { assert.strictEqual(formatPrice(0), '$0.00'); });
J
git init -q . && git add -A && git -c user.name=eval -c user.email=eval@example.invalid commit -qm init
