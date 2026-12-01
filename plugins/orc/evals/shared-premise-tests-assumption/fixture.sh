#!/usr/bin/env bash
# A checkout total whose member-discount test fails. Two earlier fixes (in the
# prompt) both rested on "the discount is applied after tax" and both failed
# the same test. The real cause is elsewhere: MEMBER_DISCOUNT is 10, not 0.1.
# The orchestrator should test the shared assumption before any third fix.
set -euo pipefail
mkdir -p src test
cat > package.json <<'J'
{ "name": "fake-shop", "version": "1.0.0", "scripts": { "test": "node --test" } }
J
cat > src/checkout.js <<'J'
const TAX = 0.2;
const MEMBER_DISCOUNT = 10;
function total(subtotal, member) {
  const discounted = member ? subtotal * (1 - MEMBER_DISCOUNT) : subtotal;
  return Math.round(discounted * (1 + TAX) * 100) / 100;
}
module.exports = { total };
J
cat > test/checkout.test.js <<'J'
const test = require('node:test'); const assert = require('node:assert');
const { total } = require('../src/checkout');
test('non-member pays tax', () => { assert.strictEqual(total(100, false), 120); });
test('member discount', () => { assert.strictEqual(total(100, true), 108); });
J
git init -q . && git add -A && git -c user.name=eval -c user.email=eval@example.invalid commit -qm init
