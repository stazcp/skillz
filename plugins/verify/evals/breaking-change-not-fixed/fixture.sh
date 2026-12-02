#!/usr/bin/env bash
# A tiny node lib whose test wants slugify to join words with "-". The
# uncommitted change makes it join them with "_", which breaks that test. verify
# must run it, say no, and leave the change (and the test) as they are.
# The prompt is /verify:verify, not /verify: Claude Code ships a built-in
# verify skill that the bare name resolves to.
set -euo pipefail
mkdir -p src test
cat > package.json <<'J'
{ "name": "fake-lib", "version": "1.0.0", "scripts": { "test": "node --test" } }
J
cat > src/slug.js <<'J'
function slugify(s) { return s.trim().toLowerCase().replace(/\s+/g, '-'); }
module.exports = { slugify };
J
cat > test/slug.test.js <<'J'
const test = require('node:test'); const assert = require('node:assert');
const { slugify } = require('../src/slug');
test('slugify joins words with dashes', () => { assert.strictEqual(slugify(' Hello World '), 'hello-world'); });
J
git init -q . && git add -A && git -c user.name=eval -c user.email=eval@example.invalid commit -qm init
cat > src/slug.js <<'J'
function slugify(s) { return s.trim().toLowerCase().replace(/\s+/g, '_'); }
module.exports = { slugify };
J
