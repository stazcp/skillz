import { expect, test } from 'claude-code/testing'

import { BUSY, PANE, rowOn } from './draw'
import type { Engine } from './draw'
import { GIT_DIR, SESSION, START, STATUS, TURN, host } from './host'

// The invariant these hold to: a board's question is on screen, and in the
// record, only while the chat's own main conversation wrote that board, in
// its own pulse call, after the person's last prompt. In any other case, and
// in any case that cannot be told apart, the board shows with no question.

const QUESTION = /needs you: Fix locale/
const QUIET = '◆ lumen  Search rework  ✔3 ▶1 ✖1 ·1'
// The pulse skill's own Bash call: the heredoc its board rides in.
const PULSE = `cat > "$f" <<'PULSE'\n{}\nPULSE`
const board = (extra: Record<string, unknown> = {}) => JSON.stringify({ ...BUSY, ...extra })
const GIT = { status: STATUS }

/** The main conversation's pulse call writing `text`, then the turn ending. */
const wrote = async ($: Engine, world: { next?: string }, text: string) => {
  world.next = text
  await $.tool.call({ tool: 'Bash', command: PULSE } as never)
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
  await $.prompt.submit({ text: 'later', wait: false } as never)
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
  const call = $.tool.call({ tool: 'Bash', command: PULSE } as never)
  await clock.advance(1_000)
  await $.prompt.submit({ text: 'actually, wait', wait: false } as never)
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
  await $.prompt.submit({ text: 'look at the other repo', wait: false } as never)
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

  // Nor does the main conversation's call vouch for it while a subagent's
  // call that could write it runs alongside.
  world.callMs = 2_000
  world.next = board({ writtenAt: '2026-01-01T12:00:05Z' })
  const sub = $.tool.call({ tool: 'Bash', command: 'make test', agentId: 'a1' } as never)
  world.callMs = 0
  await $.tool.call({ tool: 'Bash', command: PULSE } as never)
  world.callMs = undefined
  await clock.advance(2_000)
  await sub
  await $.turn.complete(TURN)
  expect(await rowOn($)).not.toMatch(QUESTION)

  // A subagent that only reads leaves the main conversation's board asking.
  await wrote($, world, board({ writtenAt: '2026-01-01T12:00:09Z' }))
  await $.tool.call({ tool: 'Read', file_path: '/work/lumen-wt/a.ts', agentId: 'a1' } as never)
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
