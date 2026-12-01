#!/usr/bin/env bash
# A client whose retry count is not the one in its defaults file: settings.js
# spreads overrides.json over the defaults, and overrides.json sets retries 4.
# The question is a small investigation, so the worker labels its claims.
set -euo pipefail
mkdir -p src
cat > src/defaults.js <<'J'
module.exports = { retries: 2, timeoutMs: 1500 };
J
cat > src/overrides.json <<'J'
{ "retries": 4 }
J
cat > src/settings.js <<'J'
const defaults = require('./defaults');
const overrides = require('./overrides.json');
module.exports = { ...defaults, ...overrides };
J
cat > src/client.js <<'J'
const settings = require('./settings');
function request(url) { return { url, retries: settings.retries, timeoutMs: settings.timeoutMs }; }
module.exports = { request };
J
git init -q . && git add -A && git -c user.name=eval -c user.email=eval@example.invalid commit -qm init
