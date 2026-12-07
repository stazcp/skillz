import { expect, test } from 'claude-code/testing'

import { BUSY, END, command, paneOn } from './draw'
import { REPO, START, TURN, host } from './host'

// What `/pulse-live` sends when it opens the pane on a chat with no board.
const ASK = { text: 'Show the pulse board.', origin: { kind: 'plugin', name: 'pulse-live', asUser: true } }
const SHOWN = 'Pulse board shown. /pulse-live minimizes it.'
const ASKED = 'Pulse board shown, and a board asked for. /pulse-live minimizes it.'
const STILL = 'Pulse board shown; a board is already asked for. /pulse-live minimizes it.'
const ASKING = 'Asking for a board…'
const RUNNING = 'No board yet, and a turn is running: ask for /pulse once it ends.'
const UNASKED = 'Could not ask for a board: ask for /pulse.'
const CUT = 'Asked for a board, but the turn ended before one came: open the pane again to ask again.'
const MISSED =
  'Asked for a board, and none came back. Pulse 0.4.0 or later writes one where this pane reads it: check it is installed and its Bash call allowed, then ask for /pulse.'

/** The pane's last line: what it says in place of a board. */
const said = async ($: Parameters<typeof paneOn>[0], props: Parameters<typeof paneOn>[1] = {}) =>
  (await paneOn($, props)).lines.at(-1)

/** `/pulse-live` until the pane is hidden, from whichever way it stands. */
const hide = async ($: Parameters<typeof paneOn>[0]) => {
  for (const _ of [1, 2, 3]) if ((await command($)) === 'Pulse board hidden.') return
  throw new Error('the pane would not hide')
}

test('opening the pane on a chat with no board asks for one, once, as the person', async ($, on) => {
  const { clock, prompts, world } = host($, on, { ...REPO, board: undefined })
  await $.session.start(START)
  await clock.settle()

  // The command's hook holds the turn a prompt would wait on: the ask goes
  // the moment the command has answered, and the pane says so until then.
  expect(await command($)).toBe(ASKED)
  expect(await said($)).toBe(ASKING)
  await clock.settle()
  expect(prompts).toEqual([ASK])

  // Minimizing is not opening, and hidden and opened again before any turn
  // has ended, the ask already out is the only one.
  expect(await command($)).toBe('Pulse board minimized. /pulse-live hides it.')
  expect(await said($)).toBe(ASKING)
  await hide($)
  expect(await command($)).toBe(STILL)
  await clock.settle()
  expect(prompts).toHaveLength(1)

  // The asked turn runs and pulse writes the board: the pane draws it.
  await $.turn.start({ text: ASK.text, turnId: 't2' })
  world.board = JSON.stringify(BUSY)
  await $.turn.complete({ ...TURN, turnId: 't2' })
  expect((await paneOn($)).lines.join('\n')).not.toMatch(/board…|No board/)
  expect((await paneOn($)).lines[0]).toMatch(/Search rework/)

  // With a board, opening the pane asks for nothing.
  await hide($)
  expect(await command($)).toBe(SHOWN)
  await clock.settle()
  expect(prompts).toHaveLength(1)
})

test("another chat's board is no board: opening the pane asks for this chat's", async ($, on) => {
  const { clock, prompts } = host($, on, { ...REPO, board: JSON.stringify({ ...BUSY, sessionId: 's-0009' }) })
  await $.turn.complete(TURN)

  expect(await command($)).toBe(ASKED)
  await clock.settle()
  expect(prompts).toEqual([ASK])
})

test('outside git the pane asks too, and draws the board pulse keeps under the home folder', async ($, on) => {
  const { clock, prompts, world } = host($, on, {})
  await $.turn.complete(TURN)

  expect(await command($)).toBe(ASKED)
  await clock.settle()
  expect(prompts).toEqual([ASK])

  await $.turn.start({ text: ASK.text, turnId: 't2' })
  world.loose = JSON.stringify(BUSY)
  await $.turn.complete({ ...TURN, turnId: 't2' })
  expect((await paneOn($)).lines[0]).toBe('◆ lumen-wt  Search rework')
})

test('nothing is asked while a turn runs, and the reason goes when it ends', async ($, on) => {
  const { clock, prompts } = host($, on, { ...REPO, board: undefined })
  await $.turn.complete(TURN)
  await $.turn.start({ text: 'carry on', turnId: 't2' })

  expect(await command($)).toBe(SHOWN)
  await clock.settle()
  expect(prompts).toEqual([])
  expect(await said($)).toBe(RUNNING)

  // The turn's end sends nothing on its own (only the person's command
  // asks), and the reason no longer holds.
  await $.turn.complete({ ...TURN, turnId: 't2' })
  await clock.settle()
  expect(prompts).toEqual([])
  expect(await said($)).toBe('No board: pulse writes one when asked for /pulse.')
})

test('background agents keep the session busy, and that holds back no ask and no answer', async ($, on) => {
  const { clock, prompts, world } = host($, on, { ...REPO, board: undefined, doing: 'busy' })

  // The engine says busy, but no main turn has started: agents are out.
  await $.session.start(START)
  expect(await command($)).toBe(ASKED)
  await clock.settle()
  expect(prompts).toEqual([ASK])

  // The board comes with a question: an answer goes too, by press and by command.
  world.board = JSON.stringify(BUSY)
  await $.turn.start({ text: ASK.text, turnId: 't2' })
  await $.turn.complete({ ...TURN, turnId: 't2' })
  expect(await command($, 'answer later')).toBe('sending: later')
  await clock.settle()
  expect(prompts.map(prompt => prompt.text)).toEqual([ASK.text, 'later'])
})

test('a main turn whose end was missed holds nothing back once the session says it is idle', async ($, on) => {
  const { clock, prompts } = host($, on, { ...REPO, board: undefined })
  await $.turn.complete(TURN)

  // The turn starts, and its end is never heard (the mod was off for it).
  await $.turn.start({ text: 'go', turnId: 't2' })
  expect(await command($)).toBe(SHOWN)
  expect(await said($)).toBe(RUNNING)

  // The engine says the session has nothing running: the flag clears.
  await $.session.state({ status: 'idle' } as never)
  await hide($)
  expect(await command($)).toBe(ASKED)
  await clock.settle()
  expect(prompts).toEqual([ASK])
})

test('an ask that waits on the command is dropped when things change before it goes', async ($, on) => {
  const { clock, prompts, world } = host($, on, { ...REPO, board: undefined })
  await $.turn.complete(TURN)

  // A turn starts between the command and the send.
  expect(await command($)).toBe(ASKED)
  await $.turn.start({ text: 'typed first', turnId: 't2' })
  await clock.settle()
  expect(prompts).toEqual([])
  expect(await said($)).toBe(RUNNING)
  await $.turn.complete({ ...TURN, turnId: 't2' })

  // The pane is hidden between the command and the send.
  await hide($)
  expect(await command($)).toBe(ASKED)
  await hide($)
  await clock.settle()
  expect(prompts).toEqual([])

  // The chat is another by then: a /clear.
  expect(await command($)).toBe(ASKED)
  await $.session.end({ ...END, reason: 'clear' })
  world.sessionId = 's-0002'
  await clock.settle()
  expect(prompts).toEqual([])
})

test('the ask goes with the command as its consent, and without on an engine that refuses that', async ($, on) => {
  const { clock, prompts, world } = host($, on, { ...REPO, board: undefined })
  await $.turn.complete(TURN)

  // Taken as it is, consent and all.
  expect(await command($)).toBe(ASKED)
  await clock.settle()
  expect(prompts).toEqual([ASK])
  await $.turn.start({ text: ASK.text, turnId: 't2' })
  world.board = JSON.stringify(BUSY)
  await $.turn.complete({ ...TURN, turnId: 't2' })

  // An engine that refuses a prompt with consent takes it without.
  world.board = undefined
  world.sessionId = 's-0002'
  await $.session.start(START)
  world.refusals = 1
  await hide($)
  expect(await command($)).toBe(ASKED)
  await clock.settle()
  expect(prompts).toEqual([ASK, ASK])
  expect(await said($)).toBe(ASKING)
})

test('an ask that is not taken, or brings no board, says why, and the next opening asks again', async ($, on) => {
  const { clock, prompts, world } = host($, on, { ...REPO, board: undefined, refusals: 2 })
  await $.turn.complete(TURN)

  // Refused with consent and without: nothing went, and the next opening may ask.
  expect(await command($)).toBe(ASKED)
  await clock.settle()
  expect(prompts).toEqual([])
  expect(await said($)).toBe(UNASKED)

  // Dropped by the session: the same.
  await hide($)
  world.isDeaf = true
  expect(await command($)).toBe(ASKED)
  await clock.settle()
  expect(await said($)).toBe(UNASKED)

  // Taken, and the turn is cut off before a board came: not pulse's doing.
  world.isDeaf = false
  await hide($)
  expect(await command($)).toBe(ASKED)
  await clock.settle()
  expect(prompts).toEqual([ASK])
  await $.turn.start({ text: ASK.text, turnId: 't2' })
  await $.turn.complete({ ...TURN, turnId: 't2', reason: 'aborted', isAborted: true })
  expect(await said($)).toBe(CUT)

  // Opened again after that turn, it asks again; the turn answers with no
  // board, so pulse is missing or too old, and the pane says so.
  await hide($)
  expect(await command($)).toBe(ASKED)
  await clock.settle()
  expect(prompts).toEqual([ASK, ASK])
  await $.turn.start({ text: ASK.text, turnId: 't3' })
  await $.turn.complete({ ...TURN, turnId: 't3' })
  expect(await said($)).toBe(MISSED)
})

test('a chat with no record, or a pane nothing draws, asks for nothing', async ($, on) => {
  const { clock, prompts, world } = host($, on, { ...REPO, board: undefined, isHosted: true })

  // A hosted session has no record, so the pane could never show a board.
  expect(await command($)).toBe(SHOWN)
  await clock.settle()
  expect(prompts).toEqual([])

  world.isHosted = false
  await $.turn.complete(TURN)
  await hide($)
  world.unplaced = 'no-surface'
  expect(await command($)).toBe('Pulse board opened, but nothing draws it here yet: no-surface')
  await clock.settle()
  expect(prompts).toEqual([])
})

test('the record says how the pane stands the moment it changes', async ($, on) => {
  const { clock, pulse, world } = host($, on, { ...REPO, board: JSON.stringify(BUSY) })
  await $.session.start(START)
  await clock.settle()
  expect(pulse().pane).toBe('closed')

  await command($)
  expect(pulse().pane).toBe('full')
  await command($)
  expect(pulse().pane).toBe('compact')
  await command($)
  expect(pulse().pane).toBe('closed')

  // The pane's own control.
  await command($)
  const ui = await $.ui.mount({ ...PANE_OF, surface: 'terminal' })
  await ui.press({ key: 'size' })
  expect(pulse().pane).toBe('compact')
  await ui.press({ key: 'size' })
  await ui.unmount()
  expect(pulse().pane).toBe('full')
  await hide($)

  // This mod turned off while the pane is up: no pane is drawn after it.
  await command($)
  expect(pulse().pane).toBe('full')
  await $.session.end({ ...END, reason: 'unload' as never })
  expect(pulse().pane).toBe('closed')
  expect(pulse().auto.endedAt).toBeUndefined()
  // Nor does a look for a board still on the clock, or any later write, say otherwise.
  world.board = JSON.stringify({ ...BUSY, title: 'Search shipped' })
  await clock.advance(9_000)
  await clock.settle()
  expect(pulse().pane).toBe('closed')
  await $.turn.complete(TURN)
  expect(pulse().pane).toBe('closed')

  // The chat ends while the pane is up: closed, and ended.
  world.sessionId = 's-0002'
  await $.session.start(START)
  await hide($).catch(() => undefined)
  await command($)
  expect(pulse('s-0002').pane).not.toBe('closed')
  await $.session.end({ ...END, sessionId: 's-0002', reason: 'other' })
  expect(pulse('s-0002')).toMatchObject({ pane: 'closed', auto: { endedAt: expect.any(String) } })
})

test('an open pane shows a board written mid-turn, and stops looking once it is hidden', async ($, on) => {
  const { clock, pulse, world } = host($, on, { ...REPO, board: undefined })
  await $.turn.complete(TURN)
  await command($)
  await clock.settle()
  await $.turn.start({ text: ASK.text, turnId: 't2' })

  // Pulse writes the board while the turn still runs: within a few seconds
  // the pane has it, with no turn end.
  world.board = JSON.stringify(BUSY)
  await clock.advance(3_000)
  await clock.settle()
  expect((await paneOn($)).lines[0]).toMatch(/Search rework/)
  expect(pulse().board.title).toBe('Search rework')

  // Hidden, it looks no more: a newer board waits for the next turn end.
  await hide($)
  await clock.advance(3_000)
  world.board = JSON.stringify({ ...BUSY, title: 'Search shipped' })
  await clock.advance(9_000)
  await clock.settle()
  expect(pulse().board.title).toBe('Search rework')
  await $.turn.complete({ ...TURN, turnId: 't2' })
  expect(pulse().board.title).toBe('Search shipped')
})

test('after a /clear the new chat\'s record says how the pane actually stands', async ($, on) => {
  const { panes, pulse, world } = host($, on, { ...REPO, board: JSON.stringify(BUSY) })
  await $.turn.complete(TURN)
  await command($)
  expect(pulse().pane).toBe('full')

  // The pane stays up through the /clear: the new chat's record says so.
  await $.session.end({ ...END, reason: 'clear' })
  world.sessionId = 's-0002'
  await $.turn.start({ text: 'hello', turnId: 't2' })
  expect(pulse('s-0002').pane).toBe('full')
  expect(pulse().pane).toBe('closed')

  // It does not survive the next one: the record says closed, not full.
  await $.session.end({ ...END, sessionId: 's-0002', reason: 'clear' })
  panes.clear()
  world.sessionId = 's-0003'
  await $.turn.start({ text: 'hello', turnId: 't3' })
  expect(pulse('s-0003').pane).toBe('closed')

  // Up but behind another plugin's pane, nobody sees it: not on screen either.
  await command($)
  expect(pulse('s-0003').pane).toBe('full')
  world.isBehind = true
  await $.turn.complete({ ...TURN, turnId: 't3' })
  expect(pulse('s-0003').pane).toBe('closed')
})

// The pane as a surface mounts it, for its own control.
const PANE_OF = {
  plugin: 'pulse-live',
  component: 'Pane',
  requestId: 'pulse-live',
  props: {
    title: 'Pulse',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const
