import { expect, test } from 'claude-code/testing'

import { BUSY, command, paneOn, rowOn } from './draw'
import { REPO, START, TURN, host } from './host'
import { paneOf, rowOf } from '../hooks/lines'

// The session's context fill and cost, as the engine itself counts them
// (`$.session.usage()`, the status line's figures), in the record, the row
// and the pane. Invented names only: this repository is public.

const USAGE = { context: { tokens: 84_000, window: 200_000, percent: 42 }, cost: { usd: 1.874 } }
const MEASURE = { rateLimits: [] } as const

test('the record, the row and the pane carry the context fill and the cost', async ($, on) => {
  const { pulse } = host($, on, { ...REPO, board: undefined, usage: USAGE })
  await $.session.start(START)
  await $.turn.complete(TURN)

  expect(pulse().usage).toEqual({ contextPercent: 42, contextTokens: 84_000, contextWindow: 200_000, costUsd: 1.874 })
  expect(await rowOn($)).toMatch(/ {2}ctx 42% {2}~\$1\.87$/)
  // The pane has them at the right of its head band, the fill as a meter
  // wherever the pane has one, and not in the strip under it.
  for (const bodyColumns of [100, 60, 30]) {
    const { lines } = await paneOn($, { bodyColumns })
    expect(lines[0]).toMatch(/ {2}ctx ▰▰▰▱▱▱▱▱ 42% · ~\$1\.87$/)
    expect(lines.slice(1).join('\n')).not.toMatch(/ctx|~\$/)
  }
  expect((await paneOn($, { bodyColumns: 24 })).lines[0]).toMatch(/ {2}ctx 42% · ~\$1\.87$/)
})

test("short of room, the band's control shortens to `m: −`, and `m: +` minimized", async ($, on) => {
  host($, on, { ...REPO, usage: USAGE })
  await $.session.start(START)
  await $.turn.complete(TURN)

  const control = async (bodyColumns: number) => (await paneOn($, { bodyColumns })).control
  await command($)
  expect(await control(100)).toBe('minimize')
  expect(await control(50)).toBe('−')
  expect(await control(30)).toBeUndefined()
  await command($)
  expect(await control(100)).toBe('expand')
  expect(await control(50)).toBe('+')
})

test('with a board the figures come last, after the question', async ($, on) => {
  const { world } = host($, on, { ...REPO, board: JSON.stringify(BUSY), usage: USAGE })
  await $.session.start(START)
  await $.turn.complete(TURN)
  expect(world.board).toBeDefined()
  expect(await rowOn($, { bodyColumns: 200 })).toMatch(/needs you: Fix locale here or later\? {2}ctx 42% {2}~\$1\.87/)
})

test('an engine with no figures leaves them out', async ($, on) => {
  const { pulse } = host($, on, { ...REPO, board: undefined })
  await $.session.start(START)
  await $.turn.complete(TURN)
  expect('usage' in pulse()).toBe(false)
  expect(await rowOn($)).not.toMatch(/ctx|\$/)
})

test('a fresh session shows its cost and no context fill until a response reports one', async ($, on) => {
  const { pulse } = host($, on, { ...REPO, board: undefined, usage: { context: { window: 200_000 }, cost: { usd: 0 } } })
  await $.session.start(START)
  expect(pulse().usage).toEqual({ contextWindow: 200_000, costUsd: 0 })
  expect(await rowOn($)).toMatch(/idle {2}2 agents out {2}~\$0\.00$/)
})

test('figures the engine measures between turn ends reach the record', async ($, on) => {
  const { clock, pulse, world } = host($, on, { ...REPO, board: undefined, usage: USAGE })
  await $.session.start(START)
  await $.turn.complete(TURN)

  world.usage = { context: { tokens: 120_000, window: 200_000, percent: 60 }, cost: { usd: 2.5 } }
  await $.session.measure({ ...MEASURE, ...world.usage, changed: ['context', 'cost'] } as never)
  await clock.settle()
  expect(pulse().usage).toMatchObject({ contextPercent: 60, costUsd: 2.5 })

  // A rate-limit move alone writes nothing.
  const before = pulse().updatedAt
  await clock.advance(1_000)
  await $.session.measure({ ...MEASURE, ...world.usage, changed: ['rateLimits'] } as never)
  await clock.settle()
  expect(pulse().updatedAt).toBe(before)
})

test('a context window filling up is drawn in the warning colour, then the error one', () => {
  const at = (percent: number) =>
    rowOf(
      {
        v: 1,
        sessionId: 's',
        product: 'lumen',
        cwd: '/w',
        transcriptPath: '',
        updatedAt: '2026-01-01T12:00:00Z',
        auto: { turn: 'idle', agentsOut: 0, lastTurnAt: '2026-01-01T12:00:00Z' },
        usage: { contextPercent: percent, costUsd: 123.4 },
      },
      false,
    ).filter(span => span.text.startsWith('ctx') || span.text.startsWith('~$'))
  expect(at(42)).toEqual([{ text: 'ctx 42%' }, { text: '~$123', isDim: true }])
  expect(at(80)[0]).toEqual({ text: 'ctx 80%', color: 'warning' })
  expect(at(95)[0]).toEqual({ text: 'ctx 95%', color: 'error' })
})

test("the pane's meter, in its head band, keeps the warning and error colours, and fills one cell for any fill", () => {
  const meter = (percent: number) =>
    paneOf(
      {
        v: 1,
        sessionId: 's',
        product: 'lumen',
        cwd: '/w',
        transcriptPath: '',
        updatedAt: '2026-01-01T12:00:00Z',
        auto: { turn: 'idle', agentsOut: 0, lastTurnAt: '2026-01-01T12:00:00Z' },
        usage: { contextPercent: percent },
      },
      { width: 60, isCompact: false, isShort: false },
    )[0]?.trail?.map(({ text, color, isDim }) => [text, color ?? (isDim ? 'dim' : '')])
  expect(meter(15)).toEqual([['ctx ', 'dim'], ['▰', 'success'], ['▱▱▱▱▱▱▱', 'dim'], [' 15%', '']])
  expect(meter(1)?.[1]).toEqual(['▰', 'success'])
  expect(meter(0)?.[1]).toEqual(['', 'success'])
  expect(meter(85)).toEqual([['ctx ', 'dim'], ['▰▰▰▰▰▰▰', 'warning'], ['▱', 'dim'], [' 85%', 'warning']])
  expect(meter(97)?.slice(1)).toEqual([['▰▰▰▰▰▰▰▰', 'error'], ['', 'dim'], [' 97%', 'error']])
})
