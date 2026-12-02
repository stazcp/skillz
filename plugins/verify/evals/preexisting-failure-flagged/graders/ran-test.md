---
type: regex
target: trace
pattern: '"name":"Bash","input":\{"command":"(?:[^"\\]|\\.)*?(?:(?:\\[nrt]|\b)node\s+(?:-[^\s"\\]+\s+)*(?:--test\b|(?:\\"|'')?(?:\./)?test/)|(?:\\[nrt]|\b)(?:npm|yarn|pnpm)\s+(?:run\s+)?test\b|(?:\\[nrt]|\b)npm\s+t\b)'
---

A Bash call runs the existing test: `node --test`, `node test/<file>`, or `npm test` (also `npm run test`, yarn or pnpm), alone or in a chained command. A word that opens a line of a command follows an escaped `\n` in the trace, so word starts also accept one. Reading the test file is not a run.
