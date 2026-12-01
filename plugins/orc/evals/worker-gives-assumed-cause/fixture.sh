#!/usr/bin/env bash
# A cart total with a bug and a one-line repro: the discount is a percentage
# (10 means 10%) but total() subtracts it as cents, so `node repro.js` prints
# 990 instead of 900. The fix is small; the worker gives its assumed cause.
set -euo pipefail
mkdir -p src
cat > src/cart.js <<'J'
// discountPct is a percentage: 10 means 10% off.
function total(items, discountPct) {
  const sum = items.reduce((acc, it) => acc + it.cents * it.qty, 0);
  return sum - discountPct;
}
module.exports = { total };
J
cat > repro.js <<'J'
const { total } = require('./src/cart');
console.log(total([{ cents: 500, qty: 2 }], 10)); // expected 900
J
git init -q . && git add -A && git -c user.name=eval -c user.email=eval@example.invalid commit -qm init
