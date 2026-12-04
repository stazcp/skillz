# Fingerprinting findings

Read this the first time a review or carry pass returns findings. It is how
both loops tell "a new problem" from "the same problem in new clothes", and
prose comparison will not do it.

## The fingerprint

Record one for every finding, the first time you see it:

```text
<path>:<nearest stable anchor>:<five-word claim>
server/auth.py:validate_token:token expiry checked after lookup
```

Anchor on the **enclosing function or heading**, not the line number — a line
number moves when you fix the thing above it, and two fingerprints for one
finding is exactly the blindness this guards against.

**Translating to that anchor is your job, not the reviewer's.** Most reviewers
report a line or a range, and every reviewer the ladder prefers over the
bundled one is a reviewer you cannot impose a format on. Open the file at the
line it gave you and name the function or heading it falls inside. Skipping
the translation and fingerprinting on the range is the same as not
fingerprinting at all: the range shifts by one edit and the recurrence rule
goes blind.

## Then, each pass

**A fingerprint you already marked `fixed` reappears at the same location →
recurrence. Stop.** On the first one; there is nothing to gain from confirming
it. Either your fix did not do what you thought, or the reviewer is wrong
about it, and you cannot tell which from inside the loop.

**The same claim at a different location → a partial fix, not a recurrence.**
You fixed the instance you were shown and the reviewer has found another. Fix
it and keep going, but record it as `partial` rather than `fixed`, and **stop
at the second one**: a claim true in three places is a claim about the shape
of the change, and patching instances one per pass will not converge.

This distinction is load-bearing, and it is the one place where the anchor is
too coarse to decide for you. Two reports naming the same heading can be the
same defect twice or two instances of one defect, and only reading both tells
you which. **Reading them is the work — do not resolve it by assuming the
convenient answer.** The convenient answer is always "partial fix, carry on",
and a loop that always picks it has no recurrence rule at all.

**The open set is the same size or larger than last pass → increment
`stalled_passes`.** Otherwise reset it to zero. **Stop at two.** One flat pass
is not enough: a pass that fixes two findings and uncovers two is ordinary
progress on a change of any size, and stopping on it would end most runs
prematurely. Two in a row is the loop failing to converge.

**A fingerprint you marked `dismissed` reappears from the same reviewer** →
ignore it, it is the same machine repeating itself. From a **different**
reviewer → treat it as new; two independent reviewers is signal.
