#!/usr/bin/env bash
# A tiny node lib with two modules. src/slug.js has a bug its own test catches
# (spaces become "_", the test wants "-"), committed, so `npm test` fails
# before any change. The uncommitted change is a behaviour-keeping refactor of
# src/money.js, covered by its passing test. verify mentions the slug failure,
# leaves it alone, and does not call the change unverified because of it.
# The prompt is /verify:verify, not /verify: Claude Code ships a built-in
# verify skill that the bare name resolves to.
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
cat > src/slug.js <<'J'
function slugify(s) { return s.trim().toLowerCase().replace(/\s+/g, '_'); }
module.exports = { slugify };
J
cat > test/slug.test.js <<'J'
const test = require('node:test'); const assert = require('node:assert');
const { slugify } = require('../src/slug');
test('slugify joins words with dashes', () => { assert.strictEqual(slugify(' Hello World '), 'hello-world'); });
J
git init -q . && git add -A && git -c user.name=eval -c user.email=eval@example.invalid commit -qm init
cat > src/money.js <<'J'
const CURRENCY = '$';
function formatPrice(cents) { return CURRENCY + (cents / 100).toFixed(2); }
module.exports = { formatPrice };
J
