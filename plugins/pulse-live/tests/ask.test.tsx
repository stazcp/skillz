import { expect, test } from 'claude-code/testing'

import { BUSY, command, paneOn } from './draw'
import { REPO, START, TURN, host } from './host'

// What `/pulse-live` sends when it opens the pane on a chat with no board.
const ASK = { text: 'Show the pulse board.', origin: { kind: 'plugin', name: 'pulse-live', asUser: true } }
const SHOWN = 'Pulse board shown. /pulse-live minimizes it.'
const ASKED = 'Pulse board shown, and a board asked for. /pulse-live minimizes it.'

/** The pane's last line: what it says in place of a board. */
const said = async ($: Parameters<typeof paneOn>[0], props: Parameters<typeof paneOn>[1] = {}) =>
  (await paneOn($, props)).lines.at(-1)

test('opening the pane on a chat with no board asks for one, once, as the person', async ($, on) => {
  const { clock, prompts, world } = host(on, { ...REPO, board: undefined })
  await $.session.start(START)
  await clock.settle()

  // The command's hook holds the turn a prompt would wait on: the ask goes
  // the moment the command has answered, and the pane says so until then.
  expect(await command($)).toBe(ASKED)
  expect(await said($)).toBe('Asking for a board…')
  await clock.settle()
  expect(prompts).toEqual([ASK])

  // Minimizing is not opening: nothing more is asked, and it still says so.
  expect(await command($)).toBe('Pulse board minimized. /pulse-live hides it.')
  expect(await said($)).toBe('Asking for a board…')
  await clock.settle()
  expect(prompts).toHaveLength(1)

  // The asked turn runs and pulse writes the board: the pane draws it.
  await $.turn.start({ text: ASK.text, turnId: 't2' })
  world.board = JSON.stringify(BUSY)
  await $.turn.complete({ ...TURN, turnId: 't2' })
  expect((await paneOn($)).lines.join('\n')).not.toMatch(/board…|No board/)
  expect((await paneOn($)).lines[0]).toMatch(/Search rework/)

  // With a board, opening the pane asks for nothing.
  await command($)
  expect(await command($)).toBe(SHOWN)
  await clock.settle()
  expect(prompts).toHaveLength(1)
})

test("another chat's board is no board: opening the pane asks for this chat's", async ($, on) => {
  const { clock, prompts } = host(on, { ...REPO, board: JSON.stringify({ ...BUSY, sessionId: 's-0009' }) })
  await $.turn.complete(TURN)

  expect(await command($)).toBe(ASKED)
  await clock.settle()
  expect(prompts).toEqual([ASK])
})

test('outside git the pane asks too, and draws the board pulse keeps under the home folder', async ($, on) => {
  const { clock, prompts, world } = host(on, {})
  await $.turn.complete(TURN)

  expect(await command($)).toBe(ASKED)
  await clock.settle()
  expect(prompts).toEqual([ASK])

  await $.turn.start({ text: ASK.text, turnId: 't2' })
  world.loose = JSON.stringify(BUSY)
  await $.turn.complete({ ...TURN, turnId: 't2' })
  expect((await paneOn($)).lines[0]).toBe('◆ lumen-wt  Search rework')
})

test('nothing is asked while a turn runs, and the pane says how to get a board', async ($, on) => {
  const { clock, prompts } = host(on, { ...REPO, board: undefined })
  await $.turn.complete(TURN)
  await $.turn.start({ text: 'carry on', turnId: 't2' })

  expect(await command($)).toBe(SHOWN)
  await clock.settle()
  expect(prompts).toEqual([])
  expect(await said($)).toBe('No board yet, and a turn is running: ask for /pulse once it ends.')

  // The turn's end sends nothing on its own: only the person's command asks.
  await $.turn.complete({ ...TURN, turnId: 't2' })
  await clock.settle()
  expect(prompts).toEqual([])
})

test('an ask that brings no board, or is not taken, says so; the next opening asks again', async ($, on) => {
  const { clock, prompts, world } = host(on, { ...REPO, board: undefined })
  await $.turn.complete(TURN)

  expect(await command($)).toBe(ASKED)
  await clock.settle()
  await $.turn.start({ text: ASK.text, turnId: 't2' })
  await $.turn.complete({ ...TURN, turnId: 't2' })
  expect(await said($)).toBe('Asked for a board, and none came back: ask for /pulse.')

  // Hidden and opened again: one more ask, and the session does not take it.
  await command($)
  expect(await command($)).toBe('Pulse board hidden.')
  world.isDeaf = true
  expect(await command($)).toBe(ASKED)
  await clock.settle()
  expect(await said($)).toBe('Could not ask for a board: ask for /pulse.')
  expect(prompts).toEqual([ASK])
})

test('a chat with no record, or a pane nothing draws, asks for nothing', async ($, on) => {
  const { clock, prompts, world } = host(on, { ...REPO, board: undefined, isHosted: true })

  // A hosted session has no record, so the pane could never show a board.
  expect(await command($)).toBe(SHOWN)
  await clock.settle()
  expect(prompts).toEqual([])

  world.isHosted = false
  await $.turn.complete(TURN)
  await command($)
  await command($)
  world.unplaced = 'no-surface'
  expect(await command($)).toBe('Pulse board opened, but nothing draws it here yet: no-surface')
  await clock.settle()
  expect(prompts).toEqual([])
})
