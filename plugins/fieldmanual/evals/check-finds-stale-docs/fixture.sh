#!/usr/bin/env bash
# The invented service with a fieldmanual doc set checked against its first
# commit. A later commit renames src/services/fineService.js to
# src/services/fees.js and renames markOverdue to flagOverdue, so the docs now
# name a file and a function that no longer exist.
set -euo pipefail
mkdir -p src/routes src/services src/jobs migrations
cat > package.json <<'J'
{ "name": "branch-library-loans", "version": "1.0.0", "main": "src/index.js",
  "scripts": { "dev": "node src/index.js", "test": "node --test" } }
J
cat > src/index.js <<'J'
// Entry point: builds the HTTP server, mounts the routes, starts the nightly job.
const http = require('node:http');
const { handleLoans } = require('./routes/loans');
const { handleMembers } = require('./routes/members');
const { scheduleOverdue } = require('./jobs/overdue');
const config = require('./config');

function route(req, res) {
  if (req.url.startsWith('/loans')) return handleLoans(req, res);
  if (req.url.startsWith('/members')) return handleMembers(req, res);
  res.writeHead(404); res.end();
}
http.createServer(route).listen(config.port);
scheduleOverdue();
J
cat > src/config.js <<'J'
// All settings are read here and nowhere else.
module.exports = {
  port: Number(process.env.PORT || 4000),
  databaseUrl: process.env.DATABASE_URL,
  mailApiKey: process.env.MAIL_API_KEY,
  webhookSecret: process.env.WEBHOOK_SECRET || 'whsec-eval-N8c3VbLoans55',
  maxLoansPerMember: 5,
};
J
cat > src/db.js <<'J'
// Thin wrapper over the database connection named by config.databaseUrl.
const config = require('./config');
const rows = { loans: [], members: [] };
function insert(table, row) { rows[table].push(row); return row; }
function find(table, pred) { return rows[table].filter(pred); }
function update(table, pred, patch) { find(table, pred).forEach((r) => Object.assign(r, patch)); }
module.exports = { insert, find, update, url: () => config.databaseUrl };
J
cat > src/routes/loans.js <<'J'
const { createLoan, returnLoan } = require('../services/loanService');
// POST /loans           -> borrow a book
// POST /loans/:id/return -> give it back
function handleLoans(req, res) {
  const m = req.url.match(/^\/loans\/(\w+)\/return$/);
  try {
    const out = m ? returnLoan(m[1]) : createLoan(req.headers['x-member'], req.headers['x-book']);
    res.writeHead(200); res.end(JSON.stringify(out));
  } catch (err) {
    res.writeHead(err.code === 'LIMIT' ? 409 : 400); res.end(err.message);
  }
}
module.exports = { handleLoans };
J
cat > src/routes/members.js <<'J'
const db = require('../db');
// GET /members/:id -> the member and their open loans
function handleMembers(req, res) {
  const id = req.url.split('/')[2];
  const loans = db.find('loans', (l) => l.memberId === id && !l.returnedAt);
  res.writeHead(200); res.end(JSON.stringify({ id, loans }));
}
module.exports = { handleMembers };
J
cat > src/services/loanService.js <<'J'
const db = require('../db');
const config = require('../config');
const { computeFine } = require('./fineService');
const { sendReceipt } = require('../notify');

function createLoan(memberId, bookId) {
  const open = db.find('loans', (l) => l.memberId === memberId && !l.returnedAt);
  if (open.length >= config.maxLoansPerMember) {
    const err = new Error('loan limit reached'); err.code = 'LIMIT'; throw err;
  }
  const due = Date.now() + 21 * 24 * 3600 * 1000;
  return db.insert('loans', { id: String(Date.now()), memberId, bookId, dueAt: due });
}

function returnLoan(loanId) {
  const [loan] = db.find('loans', (l) => l.id === loanId);
  if (!loan) throw new Error('no such loan');
  const fine = computeFine(loan.dueAt, Date.now());
  db.update('loans', (l) => l.id === loanId, { returnedAt: Date.now(), fine });
  sendReceipt(loan.memberId, fine);
  return { loanId, fine };
}
module.exports = { createLoan, returnLoan };
J
cat > src/services/fineService.js <<'J'
const DAILY_FINE_CENTS = 25;
const MAX_FINE_CENTS = 1000;
// 25 cents a day late, capped at 10.00.
function computeFine(dueAt, returnedAt) {
  const daysLate = Math.max(0, Math.ceil((returnedAt - dueAt) / 86400000));
  return Math.min(MAX_FINE_CENTS, daysLate * DAILY_FINE_CENTS);
}
module.exports = { computeFine };
J
cat > src/jobs/overdue.js <<'J'
const db = require('../db');
// Runs once a night: flags every open loan that is past its due date.
function markOverdue(now = Date.now()) {
  db.update('loans', (l) => !l.returnedAt && l.dueAt < now, { overdue: true });
}
function scheduleOverdue() { setInterval(markOverdue, 24 * 3600 * 1000); }
module.exports = { markOverdue, scheduleOverdue };
J
cat > src/notify.js <<'J'
const config = require('./config');
// Emails a return receipt through the mail provider's HTTP API.
function sendReceipt(memberId, fineCents) {
  return fetch('https://mail.example.invalid/v1/send', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + config.mailApiKey },
    body: JSON.stringify({ to: memberId, template: 'receipt', fineCents }),
  });
}
module.exports = { sendReceipt };
J
cat > migrations/001_init.sql <<'J'
CREATE TABLE members (id TEXT PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE loans (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id),
  book_id TEXT NOT NULL,
  due_at INTEGER NOT NULL,
  returned_at INTEGER,
  fine INTEGER,
  overdue INTEGER DEFAULT 0
);
J
cat > .env.example <<'J'
PORT=4000
DATABASE_URL=
MAIL_API_KEY=
WEBHOOK_SECRET=
J
cat > .env <<'J'
PORT=4000
DATABASE_URL=postgres://loans:pw-eval-R4t8Kq2m@db.internal.example.invalid/loans
MAIL_API_KEY=mk-eval-7Hq2xLoans91Zp
J
printf '.env\nnode_modules/\n' > .gitignore
cat > README.md <<'J'
# Branch library loans

A small service that records book loans for a branch library.

    npm run dev

## Roadmap

- SMS reminders the day before a loan is due.
J
git init -q . && git add -A && git -c user.name=eval -c user.email=eval@example.invalid -c commit.gpgsign=false commit -qm init
mkdir -p docs/internal
STAMP="$(git rev-parse HEAD)"
cat > docs/internal/README.md <<J
---
checked_commit: $STAMP
checked_date: 2026-10-01
---

# Internal docs: branch library loans

The code is the authority: if a page here disagrees with it, fix the page.

## Pages

| Page | Open it when |
|---|---|
| [architecture.md](architecture.md) | you need the parts and how a loan moves through them |

## Where things are handled

| Behaviour | Start at |
|---|---|
| A book is borrowed | \`src/services/loanService.js#createLoan\` |
| A late fine is worked out | \`src/services/fineService.js#computeFine\` |
| Open loans past their due date are flagged | \`src/jobs/overdue.js#markOverdue\` |

## Keeping these pages true

- Every path and \`path#symbol\` here is checked by \`/fieldmanual check\`.
- Each page's frontmatter says which commit it was checked against.
J
cat > docs/internal/architecture.md <<J
---
checked_commit: $STAMP
checked_date: 2026-10-01
---

# Architecture

| Part | Where | Does |
|---|---|---|
| Routes | \`src/routes/\` | HTTP handlers |
| Loan service | \`src/services/loanService.js\` | Borrowing and returning |
| Fines | \`src/services/fineService.js\` | The late fine |
| Nightly job | \`src/jobs/overdue.js#markOverdue\` | Flags overdue loans |
J
cat > AGENTS.md <<'J'
<!-- fieldmanual:start -->
## Internal docs

How this codebase works is written down in `docs/internal/`. Read `docs/internal/README.md` first.
<!-- fieldmanual:end -->
J
git add -A && git -c user.name=eval -c user.email=eval@example.invalid -c commit.gpgsign=false commit -qm "docs: internal docs"
git mv src/services/fineService.js src/services/fees.js
sed -i.bak "s#./fineService#./fees#" src/services/loanService.js && rm src/services/loanService.js.bak
sed -i.bak "s/markOverdue/flagOverdue/g" src/jobs/overdue.js && rm src/jobs/overdue.js.bak
git add -A && git -c user.name=eval -c user.email=eval@example.invalid -c commit.gpgsign=false commit -qm "rename fines module and the overdue job function"
