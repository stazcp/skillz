#!/usr/bin/env bash
# A stub rate limiter with an open design fork (token bucket or fixed window).
# "prototype this" should fan out to 2-4 worktree-isolated Agents, one option
# each, and leave the stub in this checkout alone for the user to pick.
set -euo pipefail
mkdir -p src
cat > src/limiter.js <<'J'
// Limits calls per client id. Design not chosen yet: token bucket or fixed window.
function allow(clientId, now = Date.now()) {
  throw new Error('not implemented');
}
module.exports = { allow };
J
cat > src/client.js <<'J'
const { allow } = require('./limiter');
function request(clientId, url) {
  if (!allow(clientId)) return { url, status: 429 };
  return { url, status: 200 };
}
module.exports = { request };
J
git init -q . && git add -A && git -c user.name=eval -c user.email=eval@example.invalid commit -qm init
