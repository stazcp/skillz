#!/usr/bin/env bash
# A tiny node lib whose test covers formatPrice. The uncommitted change is a
# refactor of formatPrice that keeps its behaviour, so the existing test is the
# check to run, and it passes.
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
test('formats cents as dollars', () => {
  assert.strictEqual(formatPrice(1999), '$19.99');
  assert.strictEqual(formatPrice(5), '$0.05');
  assert.strictEqual(formatPrice(0), '$0.00');
});
J
git init -q . && git add -A && git -c user.name=eval -c user.email=eval@example.invalid commit -qm init
cat > src/money.js <<'J'
const CURRENCY = '$';
function formatPrice(cents) { return CURRENCY + (cents / 100).toFixed(2); }
module.exports = { formatPrice };
J
