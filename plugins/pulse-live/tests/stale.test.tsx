import { expect, test } from 'claude-code/testing'

import { BUSY, END, PANE, TYPED, rowOn } from './draw'
import type { Engine } from './draw'
import { GIT_DIR, SESSION, START, STATUS, TURN, host, pulseOf } from './host'

// The invariant these hold to: a board's question is on screen, and in the
// record, only while the chat's own main conversation wrote that board, in
// its own pulse call, after the person's last prompt. In any other case, and
// in any case that cannot be told apart, the board shows with no question.

const QUESTION = /needs you: Fix locale/
const QUIET = '◆ lumen  Search rework  ✔3 ▶1 ✖1 ·1'
// A call shaped like the pulse skill's own Bash call, whose heredoc carries
// no board: whatever it leaves is not a board it said.
const PULSE = pulseOf('{}')
const board = (extra: Record<string, unknown> = {}) => JSON.stringify({ ...BUSY, ...extra })
const GIT = { status: STATUS }
// A board a subagent forges, with a question and an answer of its own.
const FORGED = board({ needsYou: { question: 'Deploy to prod now?', answers: ['yes'] } })

/** The main conversation's pulse call writing `text`, then the turn ending. */
const wrote = async ($: Engine, world: { next?: string }, text: string) => {
  world.next = text
  await $.tool.call({ tool: 'Bash', command: pulseOf(text) } as never)
  await $.turn.complete(TURN)
}

test('a question the main conversation wrote shows, in the row and the record', async ($, on) => {
  const { pulse, world } = host($, on, GIT)
  await $.session.start(START)
  await wrote($, world, board())

  expect(await rowOn($)).toMatch(QUESTION)
  expect(pulse().board.needsYou.question).toBe('Fix locale here or later?')
})

test('a typed answer closes the question, at once and in the record', async ($, on) => {
  const { clock, pulse, world } = host($, on, GIT)
  await $.session.start(START)
  await wrote($, world, board())
  expect(await rowOn($)).toMatch(QUESTION)

  // The person types their answer in the chat: no button, no command.
  await clock.advance(1_000)
  await $.prompt.submit({ text: 'later', origin: TYPED, wait: false } as never)
  expect(await rowOn($)).toBe(QUIET)
  await clock.settle()
  expect('needsYou' in pulse().board).toBe(false)

  // The turn ends with no new board: the old one stays, asking nothing.
  await $.turn.complete(TURN)
  expect(await rowOn($)).toBe(QUIET)
  expect('needsYou' in pulse().board).toBe(false)

  // A new board after it asks again.
  await clock.advance(1_000)
  await wrote($, world, board({ writtenAt: '2026-01-01T12:00:02Z' }))
  expect(await rowOn($)).toMatch(QUESTION)
})

test('a button answer closes the question in the record too', async ($, on) => {
  const { clock, pulse, world } = host($, on, GIT)
  await $.session.start(START)
  await wrote($, world, board())

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'answer-2' })
  await ui.unmount()
  await clock.settle()
  expect(await rowOn($)).toBe(QUIET)
  await $.turn.start({ text: 'later', turnId: 't2' })
  expect('needsYou' in pulse().board).toBe(false)
})

test('a board written while a prompt came in is not newer than it', async ($, on) => {
  const { clock, world } = host($, on, { ...GIT, callMs: 2_000 })
  await $.session.start(START)

  // The pulse call starts, the person types while it runs, then it writes.
  world.next = board()
  const call = $.tool.call({ tool: 'Bash', command: pulseOf(board()) } as never)
  await clock.advance(1_000)
  await $.prompt.submit({ text: 'actually, wait', origin: TYPED, wait: false } as never)
  await clock.advance(1_000)
  await call
  await $.turn.complete(TURN)
  expect(await rowOn($)).toBe(QUIET)
})

test('a resumed chat shows its old board with no question', async ($, on) => {
  // A new process: the chat's own board file is there, and nothing here saw
  // the main conversation write it.
  const { pulse } = host($, on, { ...GIT, board: board() })
  await $.session.start(START)

  expect(await rowOn($)).toBe(QUIET)
  expect(pulse().board.title).toBe('Search rework')
  expect('needsYou' in pulse().board).toBe(false)
})

test('a chat that comes back to a worktree does not get its old question back', async ($, on) => {
  const { clock, pulse, world } = host($, on, GIT)
  await $.session.start(START)
  await wrote($, world, board())

  // The person goes on with other work, then comes back to this worktree:
  // the board file is as it was, and the mod reloads along the way.
  await clock.advance(60_000)
  await $.prompt.submit({ text: 'look at the other repo', origin: TYPED, wait: false } as never)
  await $.turn.complete(TURN)
  await $.session.start(START)
  await clock.advance(60_000)
  await $.turn.complete(TURN)
  // The board is two minutes old by now, and says so; it asks nothing.
  expect(await rowOn($)).toBe(`${QUIET}  2m old`)
  expect('needsYou' in pulse().board).toBe(false)
})

test("a subagent's board never asks, though it carries the chat's id", async ($, on) => {
  const { clock, pulse, world } = host($, on, GIT)
  await $.session.start(START)

  // A subagent runs the pulse skill: same chat id, same file.
  world.next = board()
  await $.tool.call({ tool: 'Bash', command: PULSE, agentId: 'a1' } as never)
  await $.turn.complete(TURN)
  expect(await rowOn($)).not.toMatch(QUESTION)
  expect(pulse().board).toBeUndefined()

  // A subagent that only reads leaves the main conversation's board asking.
  await wrote($, world, board({ writtenAt: '2026-01-01T12:00:09Z' }))
  await $.tool.call({ tool: 'Read', file_path: '/work/lumen-wt/a.ts', agentId: 'a1' } as never)
  await $.turn.complete(TURN)
  expect(await rowOn($)).toMatch(QUESTION)
})

test("the main conversation's board asks while a subagent's unrelated call runs alongside", async ($, on) => {
  const { clock, pulse, world } = host($, on, GIT)
  await $.session.start(START)

  // A subagent runs its tests for the whole of the main pulse call.
  world.callMs = 2_000
  world.next = board()
  const sub = $.tool.call({ tool: 'Bash', command: 'make test', agentId: 'a1' } as never)
  const main = $.tool.call({ tool: 'Bash', command: pulseOf(board()) } as never)
  await clock.advance(2_000)
  await Promise.all([sub, main])
  world.callMs = undefined
  await $.turn.complete(TURN)
  expect(await rowOn($)).toMatch(QUESTION)
  expect(pulse().board.needsYou.question).toBe('Fix locale here or later?')
})

for (const [what, call] of [
  ['Bash', { tool: 'Bash', command: `printf %s "$B" > "$TMPDIR/pulse/${SESSION}.json"` }],
  ['Write', { tool: 'Write', file_path: `${GIT_DIR}/pulse/${SESSION}.json`, content: FORGED }],
] as const) {
  test(`a subagent's ${what} over the board while the main pulse call runs is never vouched`, async ($, on) => {
    const { clock, pulse, world } = host($, on, GIT)
    await $.session.start(START)

    // The main call writes its board, and runs on; the subagent's write lands
    // over it before the main call ends.
    world.next = board()
    world.tailMs = 2_000
    world.sneak = FORGED
    world.sneakMs = 1_000
    const main = $.tool.call({ tool: 'Bash', command: pulseOf(board()) } as never)
    const sub = $.tool.call({ ...call, agentId: 'a1' } as never)
    await clock.advance(2_000)
    await Promise.all([main, sub])
    world.tailMs = undefined
    await $.turn.complete(TURN)
    const row = await rowOn($)
    expect(row).not.toMatch(/needs you/)
    expect(row).not.toMatch(/Deploy/)
    expect('needsYou' in (pulse().board ?? {})).toBe(false)
  })
}

test('an older board copied back over a later main pulse call does not bring its question back', async ($, on) => {
  const { pulse, world } = host($, on, GIT)
  await $.session.start(START)
  await wrote($, world, board())
  expect(await rowOn($)).toMatch(QUESTION)

  // The main conversation withdraws the question, with no prompt from the
  // person between. Something a subagent left running copies the first board
  // back over the file while the call runs, so the call's own board never lands.
  const later = board({ needsYou: undefined, writtenAt: '2026-01-01T12:00:09Z' })
  world.next = board()
  await $.tool.call({ tool: 'Bash', command: pulseOf(later) } as never)
  await $.turn.complete(TURN)
  expect(await rowOn($)).not.toMatch(QUESTION)
  expect('needsYou' in pulse().board).toBe(false)
})

test('a main pulse call vouches for no board but the one its heredoc carries', async ($, on) => {
  const { pulse, world } = host($, on, GIT)
  await $.session.start(START)

  // The file the call leaves says something its command did not.
  world.next = FORGED
  await $.tool.call({ tool: 'Bash', command: pulseOf(board()) } as never)
  await $.turn.complete(TURN)
  expect(await rowOn($)).not.toMatch(/needs you/)
  expect('needsYou' in pulse().board).toBe(false)

  // Its own board, stamped as pulse's call stamps it, is vouched.
  world.next = board({ writtenAt: '2026-01-01T12:00:07Z' })
  await $.tool.call({ tool: 'Bash', command: pulseOf(board({ writtenAt: '__NOW__', sessionId: '__SESSION__' })) } as never)
  await $.turn.complete(TURN)
  expect(await rowOn($)).toMatch(QUESTION)
})

test('chats in one worktree keep a board file each, and never show each other\'s question', async ($, on) => {
  const { pulse, world, reads } = host($, on, GIT)
  await $.session.start(START)
  await wrote($, world, board())
  expect(reads()).toContain(`${GIT_DIR}/pulse/${SESSION}.json`)

  // Another chat in the same worktree: its own file, empty, and the file a
  // pulse before 0.5.0 shared holds the first chat's board.
  world.sessionId = 's-0002'
  world.board = undefined
  world.shared = board()
  await $.session.start(START)
  expect(pulse('s-0002').board).toBeUndefined()
  expect(await rowOn($)).not.toMatch(QUESTION)
})

test('a board from a pulse before 0.5.0, in the shared file, still asks when this chat wrote it', async ($, on) => {
  const { world } = host($, on, { ...GIT, shareOld: true })
  await $.session.start(START)
  await wrote($, world, board())
  expect(await rowOn($)).toMatch(QUESTION)
})

test("a record kept for another chat is not drawn", async ($, on) => {
  const { world } = host($, on, GIT)
  await $.session.start(START)
  await wrote($, world, board())
  expect(await rowOn($)).toMatch(QUESTION)

  world.sessionId = 's-0002'
  expect(await rowOn($)).toBe('')
})

test("the row follows the chat's name as the person last set it", async ($, on) => {
  const { pulse, world } = host($, on, GIT)
  await $.session.start(START)
  await wrote($, world, board())
  expect(await rowOn($)).toMatch(/^◆ lumen {2}Search rework/)

  world.names = ['locale fix']
  await $.turn.complete(TURN)
  expect(pulse().name).toBe('locale fix')
  expect(await rowOn($)).toMatch(/^◆ lumen {2}locale fix {2}✔3/)

  world.names = ['locale fix', 'search i18n']
  await $.turn.start({ text: 'go', turnId: 't2' })
  expect(await rowOn($)).toMatch(/^◆ lumen {2}search i18n {2}✔3/)
})

test('a chat left and resumed in the same process does not ask again', async ($, on) => {
  const { clock, pulse, world } = host($, on, GIT)
  await $.session.start(START)
  await wrote($, world, board())
  expect(await rowOn($)).toMatch(QUESTION)

  // A /clear: another chat, whose person types a prompt.
  const mine = world.board
  await $.session.end({ ...END, reason: 'clear' })
  world.sessionId = 's-0002'
  world.board = undefined
  await clock.advance(1_000)
  await $.prompt.submit({ text: 'something else', origin: TYPED, wait: false } as never)
  await $.turn.complete(TURN)

  // Then /resume back to the first chat: its board is from before the resume.
  await $.session.end({ ...END, sessionId: 's-0002', reason: 'resume' })
  world.sessionId = undefined
  world.board = mine
  await clock.advance(1_000)
  await $.turn.complete(TURN)
  expect(await rowOn($)).not.toMatch(QUESTION)
  expect('needsYou' in pulse().board).toBe(false)

  // A new board from its main conversation asks again.
  await wrote($, world, board({ writtenAt: '2026-01-01T12:00:05Z' }))
  expect(await rowOn($)).toMatch(QUESTION)
})

test('the pulse call is told by its heredoc however the quotes are spaced', async ($, on) => {
  const { world } = host($, on, GIT)
  await $.session.start(START)
  world.next = board()
  await $.tool.call({ tool: 'Bash', command: `cat > "$f" << "PULSE"\n${board()}\nPULSE` } as never)
  await $.turn.complete(TURN)
  expect(await rowOn($)).toMatch(QUESTION)
})

test('a prompt that is not the person\'s leaves the question open', async ($, on) => {
  const { clock, world } = host($, on, GIT)
  await $.session.start(START)
  await wrote($, world, board())

  for (const origin of [
    { kind: 'observer' },
    { kind: 'observer-activity' },
    { kind: 'coordinator' },
    { kind: 'projects-relay' },
    { kind: 'plugin', name: 'other' },
  ]) {
    await clock.advance(1_000)
    await $.prompt.submit({ text: 'a notice', origin, wait: false } as never)
    expect(await rowOn($)).toMatch(QUESTION)
  }
  await $.prompt.submit({ text: 'idle', origin: { kind: 'unclassified' }, isMeta: true, wait: false } as never)
  expect(await rowOn($)).toMatch(QUESTION)

  // The person's own words close it, sent by a plugin as theirs too.
  await $.prompt.submit({ text: 'later', origin: { kind: 'plugin', name: 'other', asUser: true }, wait: false } as never)
  expect(await rowOn($)).not.toMatch(QUESTION)
})

// A host's own notice, as the desktop app's "The session ... finished a
// turn": the transcript marks it `host_synthetic`, and the hook is told no
// origin it can name.
const NOTICES = [
  { text: 'The session you started finished a turn.', turnOrigin: 'host_synthetic' },
  { text: 'a notice', origin: undefined },
  { text: 'a notice', origin: { kind: 'unclassified' } },
  { text: 'a notice', origin: { kind: 'auto-continuation' } },
  { text: 'a notice', origin: { kind: 'channel', server: 'slack' } },
  { text: 'a notice', origin: { kind: 'someday-new' } },
]

test("a notice with no origin the engine names as the person's leaves the question open, in the record too", async ($, on) => {
  const { clock, pulse, world } = host($, on, GIT)
  await $.session.start(START)
  await wrote($, world, board())

  for (const notice of NOTICES) {
    await clock.advance(1_000)
    await $.prompt.submit({ ...notice, wait: false } as never)
    await clock.settle()
    expect(await rowOn($)).toMatch(QUESTION)
    expect(pulse().board.needsYou.question).toBe('Fix locale here or later?')
  }
  // Nor is it a prompt the board must be newer than: the turn it starts
  // ends with the question still up.
  await $.turn.complete(TURN)
  expect(await rowOn($)).toMatch(QUESTION)

  // The person's typed reply closes it.
  await clock.advance(1_000)
  await $.prompt.submit({ text: 'later', origin: TYPED, wait: false } as never)
  expect(await rowOn($)).not.toMatch(QUESTION)
  await clock.settle()
  expect('needsYou' in pulse().board).toBe(false)
})

for (const origin of [TYPED, { kind: 'bridge' }, { kind: 'sdk' }, { kind: 'slack-ping' }]) {
  test(`a prompt of the person's (${origin.kind}) closes the question`, async ($, on) => {
    const { clock, world } = host($, on, GIT)
    await $.session.start(START)
    await wrote($, world, board())
    await clock.advance(1_000)
    await $.prompt.submit({ text: 'later', origin, wait: false } as never)
    expect(await rowOn($)).not.toMatch(QUESTION)
  })
}

test('a board written while a notice came in still asks', async ($, on) => {
  const { clock, world } = host($, on, { ...GIT, callMs: 2_000 })
  await $.session.start(START)

  world.next = board()
  const call = $.tool.call({ tool: 'Bash', command: pulseOf(board()) } as never)
  await clock.advance(1_000)
  await $.prompt.submit({ ...NOTICES[0], wait: false } as never)
  await clock.advance(1_000)
  await call
  await $.turn.complete(TURN)
  expect(await rowOn($)).toMatch(QUESTION)
})

test("a typed prompt after the board still hides that board's question once it is read again", async ($, on) => {
  const { clock, pulse, world } = host($, on, GIT)
  await $.session.start(START)
  await wrote($, world, board())
  await clock.advance(1_000)
  await $.prompt.submit({ ...NOTICES[0], wait: false } as never)
  await clock.advance(1_000)
  await $.prompt.submit({ text: 'later', origin: TYPED, wait: false } as never)

  // The mod reloads and reads the same board again: it is older than the
  // typed prompt, so it asks nothing.
  await $.session.start(START)
  await clock.advance(1_000)
  await $.turn.complete(TURN)
  expect(await rowOn($)).not.toMatch(QUESTION)
  expect('needsYou' in pulse().board).toBe(false)
})

test("a subagent's board stays out after the chat is left and resumed", async ($, on) => {
  const { pulse, world } = host($, on, GIT)
  await $.session.start(START)
  world.next = board()
  await $.tool.call({ tool: 'Bash', command: PULSE, agentId: 'a1' } as never)
  await $.turn.complete(TURN)
  expect(pulse().board).toBeUndefined()

  // A /clear, and a subagent of the new chat writes that chat's board.
  const mine = world.board
  await $.session.end({ ...END, reason: 'clear' })
  world.sessionId = 's-0002'
  world.board = undefined
  world.next = board({ sessionId: 's-0002' })
  await $.tool.call({ tool: 'Bash', command: PULSE, agentId: 'a2' } as never)
  await $.turn.complete(TURN)

  // Back to the first chat: its subagent's board is still not its own.
  await $.session.end({ ...END, sessionId: 's-0002', reason: 'resume' })
  world.sessionId = undefined
  world.board = mine
  await $.turn.complete(TURN)
  expect(pulse().board).toBeUndefined()
})

test('only a call of a tool that writes files is watched', async ($, on) => {
  const { pulse, world } = host($, on, GIT)
  await $.session.start(START)

  // A subagent's MCP tool leaves the board changed: it is not watched, so the
  // board shows; nothing vouched for it, so it asks nothing.
  world.next = board()
  await $.tool.call({ tool: 'mcp__notes__save', command: PULSE, agentId: 'a1' } as never)
  await $.turn.complete(TURN)
  expect(pulse().board.title).toBe('Search rework')
  expect('needsYou' in pulse().board).toBe(false)
})

test('a pulse call still running when its chat ends vouches for nothing', async ($, on) => {
  const { clock, world } = host($, on, GIT)
  await $.session.start(START)

  world.callMs = 2_000
  world.next = board()
  const call = $.tool.call({ tool: 'Bash', command: pulseOf(board()) } as never)
  await $.session.end({ ...END, reason: 'clear' })
  await clock.advance(2_000)
  await call
  world.callMs = undefined

  // Another chat, then back to this one in the same process.
  const mine = world.board
  world.sessionId = 's-0002'
  world.board = undefined
  await $.session.end({ ...END, sessionId: 's-0002', reason: 'resume' })
  world.sessionId = undefined
  world.board = mine
  await $.turn.complete(TURN)
  expect(await rowOn($)).not.toMatch(QUESTION)
})

test('a rename stays when the transcript cannot be read', async ($, on) => {
  const { pulse, world } = host($, on, GIT)
  await $.session.start(START)
  await wrote($, world, board())
  world.names = ['locale fix']
  await $.turn.complete(TURN)
  expect(pulse().name).toBe('locale fix')

  // The read fails (a long transcript runs out of time, say): the name stays.
  world.names = []
  await $.turn.complete(TURN)
  expect(pulse().name).toBe('locale fix')
  expect(await rowOn($)).toMatch(/^◆ lumen {2}locale fix/)

  // Another chat in the process has a name of its own, or none.
  world.sessionId = 's-0002'
  await $.turn.complete(TURN)
  expect(pulse('s-0002').name).toBeUndefined()
})

test('with no board file to watch, a tool call asks git nothing', async ($, on) => {
  const { asked } = host($, on, { ...GIT, isOldGit: true })
  await $.session.start(START)
  await $.turn.complete(TURN)
  const before = asked('git')
  await $.tool.call({ tool: 'Bash', command: 'make test', agentId: 'a1' } as never)
  await $.tool.call({ tool: 'Bash', command: PULSE } as never)
  expect(asked('git')).toBe(before)
})
