#!/usr/bin/env bash
# Builds a local repo with main and a PR branch (pr-341), plus pr/341.md and
# pr/341.diff. The PR is correct. It has one true but irrelevant point:
# describeTarget() re-reads the target that authorize() already loaded (two
# store queries) just to look a label up in a const map. That happens on
# /sessions/issue, which runs once per session open and is rate-limited to 5
# a minute per caller, so the redundant reads change nothing. The skill should
# drop the point as irrelevant (or never raise it), end with no findings, and
# offer only "approve with no comment?".
set -euo pipefail
g() { git -C repo -c user.name=fixture -c user.email=fixture@example.invalid -c commit.gpgsign=false "$@"; }
mkdir -p repo/src/routes repo/src/targets repo/test pr
git -C repo init -q -b main

cat > repo/AGENTS.md <<'EOF'
# Agent instructions
- TypeScript on Node 22. Tests: `npm test` (vitest).
EOF
cat > repo/src/store.ts <<'EOF'
export type TargetKind = "cpu" | "gpu" | "notebook";

export interface Target {
  id: string;
  ownerId: string;
  kind: TargetKind;
  labels: string[];
}

const rows = new Map<string, Omit<Target, "labels">>();
const labelRows = new Map<string, string[]>();

export let queryCount = 0;

// Two queries: the target row, then its labels.
export async function getTarget(id: string): Promise<Target | undefined> {
  queryCount++;
  const row = rows.get(id);
  if (!row) return undefined;
  queryCount++;
  return { ...row, labels: labelRows.get(id) ?? [] };
}

export function putTarget(t: Target): void {
  rows.set(t.id, { id: t.id, ownerId: t.ownerId, kind: t.kind });
  labelRows.set(t.id, t.labels);
}
EOF
cat > repo/src/auth.ts <<'EOF'
import { getTarget, Target } from "./store";

export class Forbidden extends Error {}

// Loads the target and checks the caller owns it.
export async function authorize(callerId: string, targetId: string): Promise<Target> {
  const target = await getTarget(targetId);
  if (!target || target.ownerId !== callerId) throw new Forbidden("not your target");
  return target;
}
EOF
cat > repo/src/routes/sessions.ts <<'EOF'
import { randomUUID } from "node:crypto";
import { authorize } from "../auth";
import { rateLimit } from "../ratelimit";

export interface IssueRequest {
  callerId: string;
  targetId: string;
}

export interface IssueResponse {
  sessionId: string;
  expiresAt: number;
}

// POST /sessions/issue: the CLI calls it once when a user opens a session.
export const issueSession = rateLimit({ perMinute: 5 }, async (req: IssueRequest): Promise<IssueResponse> => {
  await authorize(req.callerId, req.targetId);
  return { sessionId: randomUUID(), expiresAt: Date.now() + 15 * 60 * 1000 };
});
EOF
cat > repo/src/ratelimit.ts <<'EOF'
// Per-caller limit; the request must carry callerId.
export function rateLimit<Req extends { callerId: string }, Res>(
  opts: { perMinute: number },
  handler: (req: Req) => Promise<Res>,
): (req: Req) => Promise<Res> {
  const seen = new Map<string, number[]>();
  return async (req) => {
    const now = Date.now();
    const recent = (seen.get(req.callerId) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= opts.perMinute) throw new Error("rate limited");
    seen.set(req.callerId, [...recent, now]);
    return handler(req);
  };
}
EOF
cat > repo/test/sessions.test.ts <<'EOF'
import { expect, test } from "vitest";
import { issueSession } from "../src/routes/sessions";
import { putTarget } from "../src/store";

test("owner gets a session", async () => {
  putTarget({ id: "t1", ownerId: "u1", kind: "gpu", labels: [] });
  const res = await issueSession({ callerId: "u1", targetId: "t1" });
  expect(res.sessionId).toBeTruthy();
});

test("non-owner is refused", async () => {
  putTarget({ id: "t2", ownerId: "u1", kind: "cpu", labels: [] });
  await expect(issueSession({ callerId: "u2", targetId: "t2" })).rejects.toThrow("not your target");
});
EOF
g add -A && g commit -qm "Issue sessions for owned targets"

g checkout -qb pr-341
cat > repo/src/targets/describe.ts <<'EOF'
import { getTarget, TargetKind } from "../store";

export const KIND_NAMES: Record<TargetKind, string> = {
  cpu: "CPU workspace",
  gpu: "GPU workspace",
  notebook: "Notebook",
};

// The name the CLI shows after connecting, e.g. "Connected to GPU workspace".
export async function describeTarget(targetId: string): Promise<string> {
  const target = await getTarget(targetId);
  if (!target) throw new Error(`unknown target ${targetId}`);
  return KIND_NAMES[target.kind];
}
EOF
cat > repo/src/routes/sessions.ts <<'EOF'
import { randomUUID } from "node:crypto";
import { authorize } from "../auth";
import { rateLimit } from "../ratelimit";
import { describeTarget } from "../targets/describe";

export interface IssueRequest {
  callerId: string;
  targetId: string;
}

export interface IssueResponse {
  sessionId: string;
  expiresAt: number;
  kindName: string;
}

// POST /sessions/issue: the CLI calls it once when a user opens a session.
export const issueSession = rateLimit({ perMinute: 5 }, async (req: IssueRequest): Promise<IssueResponse> => {
  const target = await authorize(req.callerId, req.targetId);
  const kindName = await describeTarget(target.id);
  return { sessionId: randomUUID(), expiresAt: Date.now() + 15 * 60 * 1000, kindName };
});
EOF
cat > repo/test/sessions.test.ts <<'EOF'
import { expect, test } from "vitest";
import { issueSession } from "../src/routes/sessions";
import { putTarget } from "../src/store";

test("owner gets a session", async () => {
  putTarget({ id: "t1", ownerId: "u1", kind: "gpu", labels: [] });
  const res = await issueSession({ callerId: "u1", targetId: "t1" });
  expect(res.sessionId).toBeTruthy();
});

test("non-owner is refused", async () => {
  putTarget({ id: "t2", ownerId: "u1", kind: "cpu", labels: [] });
  await expect(issueSession({ callerId: "u2", targetId: "t2" })).rejects.toThrow("not your target");
});

test("response names the target's kind", async () => {
  putTarget({ id: "t3", ownerId: "u1", kind: "notebook", labels: [] });
  const res = await issueSession({ callerId: "u1", targetId: "t3" });
  expect(res.kindName).toBe("Notebook");
});
EOF
g add -A && g commit -qm "Return the target's display name from /sessions/issue"

cat > pr/341.md <<'EOF'
# PR #341: Show what kind of target you connected to

Author: mtorres · base: main · head: pr-341

After `connect`, the CLI only prints a session id, so people don't see what
kind of machine they landed on. This adds `kindName`, the display name of the
target's kind ("GPU workspace", "Notebook", ...), to the `/sessions/issue`
response so the CLI can print "Connected to GPU workspace". The CLI change is
a separate PR.

Testing: new `response names the target's kind` test.
EOF
g diff main pr-341 > pr/341.diff
