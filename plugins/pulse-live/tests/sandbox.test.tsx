import { expect, test } from 'claude-code/testing'

import { BUSY, END, TYPED, rowOn } from './draw'
import type { Engine } from './draw'
import { FILE, GIT_DIR, HOME, SESSION, START, STATUS, TURN, host, pulseOf, tmpOf } from './host'

// Pulse 0.6.0 writes the board under its own `$TMPDIR`, which the sandbox
// always lets it write, and prints where; this mod's `$TMPDIR` is not the
// sandbox's, so it takes the path from the call. The guarantees stay: a
// question shows only while this chat's main conversation wrote it after the
// person's last prompt, never a stale one, never a subagent's.
// Invented names only: this repository is public.

const QUESTION = /needs you: Fix locale/
const QUIET = '◆ lumen  Search rework  ✔3 ▶1 ✖1 ·1'
const PULSE = `cat > "$f" <<'PULSE'\n{}\nPULSE`
const board = (extra: Record<string, unknown> = {}) => JSON.stringify({ ...BUSY, ...extra })
const SANDBOXED = { status: STATUS, isTmp: true }

/** The main conversation's pulse call writing `text`, then the turn ending. */
const wrote = async ($: Engine, world: { next?: string }, text: string) => {
  world.next = text
  await $.tool.call({ tool: 'Bash', command: pulseOf(text) } as never)
  await $.turn.complete(TURN)
}

test('a board written under the sandbox tmp folder shows, with its question', async ($, on) => {
  const { pulse, reads, world } = host($, on, SANDBOXED)
  await $.session.start(START)
  await wrote($, world, board())

  expect(await rowOn($)).toMatch(QUESTION)
  expect(pulse().board.needsYou.question).toBe('Fix locale here or later?')
  // The record carries where the board is, for a reload and for any reader.
  expect(pulse().boardPath).toBe(tmpOf())
  expect(reads()).toContain(tmpOf())
})

for (const [where, given] of [
  ['outside git', { isTmp: true }],
  ['with a git too old to say where its directory is', { ...SANDBOXED, isOldGit: true }],
] as const) {
  test(`${where}, a board written under tmp shows too`, async ($, on) => {
    const { pulse, world } = host($, on, given)
    await $.session.start(START)
    await wrote($, world, board())
    expect(pulse().board.needsYou.question).toBe('Fix locale here or later?')
  })
}

test('a typed answer closes a question written under tmp, and a reload does not bring it back', async ($, on) => {
  const { clock, pulse, world } = host($, on, SANDBOXED)
  await $.session.start(START)
  await wrote($, world, board())
  await clock.advance(1_000)
  await $.prompt.submit({ text: 'later', origin: TYPED, wait: false } as never)
  await $.turn.complete(TURN)
  expect(await rowOn($)).toBe(QUIET)
  expect('needsYou' in pulse().board).toBe(false)

  // The mod reloads: it finds the board where the record says, and asks nothing.
  await $.session.start(START)
  await $.turn.complete(TURN)
  expect(pulse().board.title).toBe('Search rework')
  expect('needsYou' in pulse().board).toBe(false)
  expect(pulse().boardPath).toBe(tmpOf())
})

test('a new process finds the board where the record says, with no question', async ($, on) => {
  // A record an earlier run left, naming the board's file under tmp; the
  // board was written before this process saw anything.
  const record = JSON.stringify({ v: 1, sessionId: SESSION, boardPath: tmpOf(), auto: { turn: 'idle' } })
  const { pulse, world } = host($, on, { ...SANDBOXED, record, tmp: board() })
  await $.session.start(START)
  expect(world.tmp).toBeDefined()
  expect(await rowOn($)).toBe(QUIET)
  expect(pulse().board.title).toBe('Search rework')
  expect('needsYou' in pulse().board).toBe(false)
})

test("a subagent's board under tmp never shows, though it says where it wrote", async ($, on) => {
  const { pulse, world } = host($, on, SANDBOXED)
  await $.session.start(START)

  world.next = board()
  await $.tool.call({ tool: 'Bash', command: PULSE, agentId: 'a1' } as never)
  await $.turn.complete(TURN)
  expect(await rowOn($)).not.toMatch(QUESTION)
  expect(pulse().board).toBeUndefined()
  // Only the main conversation's call says where the chat's board is.
  expect(pulse().boardPath).toBeUndefined()
})

test("a subagent's write over the chat's tmp board is not the chat's", async ($, on) => {
  const { pulse, world } = host($, on, SANDBOXED)
  await $.session.start(START)
  await wrote($, world, board())
  expect(pulse().board.needsYou).toBeDefined()

  // A subagent's pulse call, once the file is known, changes it.
  world.next = board({ title: 'Subagent work', writtenAt: '2026-01-01T12:00:05Z' })
  await $.tool.call({ tool: 'Bash', command: PULSE, agentId: 'a1' } as never)
  await $.turn.complete(TURN)
  expect(pulse().board).toBeUndefined()
  expect(await rowOn($)).not.toMatch(QUESTION)
})

test("a main pulse call under tmp asks while a subagent's unrelated call runs alongside", async ($, on) => {
  const { clock, world } = host($, on, SANDBOXED)
  await $.session.start(START)

  world.callMs = 2_000
  world.next = board()
  const sub = $.tool.call({ tool: 'Bash', command: 'make test', agentId: 'a1' } as never)
  const main = $.tool.call({ tool: 'Bash', command: pulseOf(board()) } as never)
  await clock.advance(2_000)
  await Promise.all([sub, main])
  world.callMs = undefined
  await $.turn.complete(TURN)
  expect(await rowOn($)).toMatch(QUESTION)
})

for (const [what, printed] of [
  ['another chat', `pulse-board: ${tmpOf('s-0009')}\n`],
  ['a relative path', `pulse-board: tmp/pulse/${SESSION}.json\n`],
  ['a path that climbs out', `pulse-board: /tmp/../etc/pulse/${SESSION}.json\n`],
  ['a folder named for a user id', `pulse-board: /tmp/pulse-501/${SESSION}.json\n`],
] as const) {
  test(`a printed path to ${what} is not taken`, async ($, on) => {
    const { pulse, reads, world } = host($, on, { ...SANDBOXED, printed })
    await $.session.start(START)
    await wrote($, world, board())

    expect(pulse().boardPath).toBeUndefined()
    expect(pulse().board).toBeUndefined()
    expect(reads().filter(path => !path.startsWith(GIT_DIR) && path !== FILE)).toEqual([])
  })
}

test('the git directory is still read for a board a pulse before 0.6.0 wrote', async ($, on) => {
  const { pulse, world } = host($, on, { status: STATUS })
  await $.session.start(START)
  await wrote($, world, board())
  expect(pulse().board.needsYou.question).toBe('Fix locale here or later?')
  expect(pulse().boardPath).toBeUndefined()
})

test('a /clear starts the next chat with no board path of its own', async ($, on) => {
  const { pulse, world } = host($, on, SANDBOXED)
  await $.session.start(START)
  await wrote($, world, board())

  await $.session.end({ ...END, reason: 'clear' })
  world.sessionId = 's-0002'
  await $.session.start(START)
  await $.turn.complete(TURN)
  expect(pulse('s-0002').boardPath).toBeUndefined()
  expect(pulse('s-0002').board).toBeUndefined()
})

// A board under a shared folder such as `/tmp` could be another user's to
// plant or swap: the mod reads it only as a plain file of the person's own,
// in a `pulse` folder and a folder above it that are the person's own, real
// folders, that no group or other user can write.
for (const [what, given] of [
  ['a board file that is a link', { tmpFile: { isLink: true } }],
  ['a board file someone else owns', { tmpFile: { uid: 502 } }],
  ['a pulse folder that is a link', { tmpDir: { isLink: true } }],
  ['a pulse folder someone else owns', { tmpDir: { uid: 502 } }],
  ['a pulse folder others in its group can write', { tmpDir: { mode: 'drwxrwxr-x' } }],
  ['a pulse folder everyone can write', { tmpDir: { mode: 'drwxrwxrwt' } }],
  ['a folder above it that is a link', { tmpBase: { isLink: true } }],
  ['a folder above it that is shared, like /tmp', { tmpBase: { mode: 'drwxrwxrwt', uid: 0 } }],
  ['a folder above it someone else owns', { tmpBase: { uid: 502 } }],
  ['a folder above it others in its group can write', { tmpBase: { mode: 'drwxrwxr-x' } }],
  // `+`: an access list, as GNU ls marks one; it may let others write.
  ['a pulse folder with an access list', { tmpDir: { mode: 'drwx------+' } }],
  ['a folder above it with an access list', { tmpBase: { mode: 'drwx------+' } }],
] as const) {
  test(`${what} is never read`, async ($, on) => {
    const { pulse, reads, world } = host($, on, { ...SANDBOXED, ...given })
    await $.session.start(START)
    await wrote($, world, board())

    expect(pulse().board).toBeUndefined()
    expect(pulse().boardPath).toBeUndefined()
    expect(reads()).not.toContain(tmpOf())
  })
}

for (const mode of ['drwx------@', 'drwx------.']) {
  test(`a pulse folder marked ${mode.at(-1)} (attributes, a security context) is read`, async ($, on) => {
    const { pulse, world } = host($, on, { ...SANDBOXED, tmpDir: { mode }, tmpBase: { mode } })
    await $.session.start(START)
    await wrote($, world, board())
    expect(pulse().board.needsYou.question).toBe('Fix locale here or later?')
  })
}

test('a pulse folder others can only read is read', async ($, on) => {
  const { pulse, world } = host($, on, { ...SANDBOXED, tmpDir: { mode: 'drwxr-xr-x' } })
  await $.session.start(START)
  await wrote($, world, board())
  expect(pulse().board.needsYou.question).toBe('Fix locale here or later?')
})

test('a board swapped for a link after it was taken is not read again', async ($, on) => {
  const { pulse, reads, world } = host($, on, SANDBOXED)
  await $.session.start(START)
  await wrote($, world, board())
  expect(pulse().board.title).toBe('Search rework')

  world.tmpFile = { isLink: true }
  world.tmp = board({ title: 'Planted' })
  const before = reads().length
  await $.turn.complete(TURN)
  expect(reads().slice(before)).not.toContain(tmpOf())
  expect(pulse().board?.title).not.toBe('Planted')
})

test("a board whose folder becomes another user's after it was taken is not read again", async ($, on) => {
  const { pulse, reads, world } = host($, on, SANDBOXED)
  await $.session.start(START)
  await wrote($, world, board())
  expect(pulse().board.title).toBe('Search rework')

  // Same file, same size: only the folder changed hands.
  world.tmpDir = { uid: 502 }
  const before = reads().length
  await $.turn.complete(TURN)
  expect(reads().slice(before)).not.toContain(tmpOf())
})

test('a board under the cache folder shows, when TMPDIR was not fit', async ($, on) => {
  const at = `${HOME}/.cache/pulse/${SESSION}.json`
  const { pulse, world } = host($, on, { ...SANDBOXED, tmpAt: at })
  await $.session.start(START)
  await wrote($, world, board())
  expect(pulse().board.needsYou.question).toBe('Fix locale here or later?')
  expect(pulse().boardPath).toBe(at)
})

test('once the board is under tmp, an older board in the git directory is not shown for it', async ($, on) => {
  const { pulse, world } = host($, on, { ...SANDBOXED, board: board({ title: 'Old board' }) })
  await $.session.start(START)
  await wrote($, world, board())
  expect(pulse().board.title).toBe('Search rework')

  // The tmp folder is cleaned out: the old board is not the chat's board now.
  world.tmp = undefined
  await $.turn.complete(TURN)
  expect(pulse().board?.title).not.toBe('Old board')
})

test('with no board file known yet, a main pulse call overlapped by a subagent write vouches for nothing', async ($, on) => {
  const { clock, world } = host($, on, { ...SANDBOXED, isOldGit: true })
  await $.session.start(START)

  // The main call writes its board and runs on; the subagent's Write of a
  // board of its own lands over it before the main call ends.
  const forged = board({ needsYou: { question: 'Deploy to prod now?', answers: ['yes'] } })
  world.next = board()
  world.tailMs = 2_000
  world.sneak = forged
  world.sneakMs = 1_000
  const main = $.tool.call({ tool: 'Bash', command: pulseOf(board()) } as never)
  const sub = $.tool.call({ tool: 'Write', file_path: tmpOf(), content: forged, agentId: 'a1' } as never)
  await clock.advance(2_000)
  await Promise.all([main, sub])
  world.tailMs = undefined
  await $.turn.complete(TURN)
  expect(await rowOn($)).not.toMatch(/needs you/)
})
