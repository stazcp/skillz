import { expect, test } from 'claude-code/testing'

import { END, TYPED, command, rowOn } from './draw'
import { REPO, START, TURN, host } from './host'

// An orc session opens the pane on its own, once per chat; any other session
// is as it was. Invented names only: this repository is public.
const ORC = 'orc:orchestrator'
const START_TURN = { text: 'go', turnId: 't2' } as const

const hide = async ($: Parameters<typeof command>[0]) => {
  for (const _ of [1, 2, 3]) if ((await command($)) === 'Pulse board hidden.') return
  throw new Error('the pane would not hide')
}

test('a session run as orc opens the pane at its start, asking for nothing', async ($, on) => {
  const { clock, panes, prompts, pulse } = host($, on, { ...REPO, agent: ORC })

  await $.session.start(START)
  await clock.settle()
  expect([...panes]).toEqual(['pulse-live'])
  // The same state `/pulse-live` gives, so pulse prints its one line.
  expect(pulse().pane).toBe('full')
  expect(await rowOn($)).toBe('')
  // Opened on its own, it sends nothing the person did not send.
  expect(prompts).toEqual([])

  // The person's controls work as ever.
  expect(await command($)).toBe('Pulse board minimized. /pulse-live hides it.')
  expect(pulse().pane).toBe('compact')
})

test('a pane the person closed stays closed for that chat', async ($, on) => {
  const { clock, panes, pulse } = host($, on, { ...REPO, agent: ORC })
  await $.session.start(START)
  await clock.settle()

  // Hidden by the command.
  await hide($)
  for (const _ of [1, 2]) {
    await $.turn.start(START_TURN)
    await $.turn.complete({ ...TURN, turnId: 't2' })
  }
  // Nor does a reload of this mod bring it back.
  await $.session.start(START)
  await clock.settle()
  expect([...panes]).toEqual([])
  expect(pulse().pane).toBe('closed')
  expect(await rowOn($)).toMatch(/^◆ lumen/)
})

test('a pane closed by its own mark stays closed too', async ($, on) => {
  const { clock, panes, pulse } = host($, on, { ...REPO, agent: ORC })
  await $.session.start(START)
  await clock.settle()

  // Gone from the engine's list, as the person's close leaves it.
  panes.clear()
  await $.turn.start(START_TURN)
  await $.turn.complete({ ...TURN, turnId: 't2' })
  await clock.settle()
  expect([...panes]).toEqual([])
  expect(pulse().pane).toBe('closed')
})

test('a new chat in an orc session gets its pane again', async ($, on) => {
  const { clock, panes, pulse, world } = host($, on, { ...REPO, agent: ORC })
  await $.session.start(START)
  await clock.settle()
  await hide($)

  await $.session.end({ ...END, reason: 'clear' })
  world.sessionId = 's-0002'
  await $.session.start(START)
  await clock.settle()
  expect([...panes]).toEqual(['pulse-live'])
  expect(pulse('s-0002').pane).toBe('full')
})

test('loading the orc skill opens the pane, in that chat only', async ($, on) => {
  const { clock, panes, pulse, world } = host($, on, REPO)
  await $.session.start(START)
  await clock.settle()

  // Another skill is not orc's, however it is named.
  await $.skill.prompt({ skill: 'review', text: 'Review it.', pluginName: 'tester' })
  await $.skill.prompt({ skill: 'orc', text: 'Not orc.', pluginName: 'tester' })
  expect([...panes]).toEqual([])

  // Its answer passes through untouched.
  const loaded = await $.skill.prompt({ skill: 'orc:orc', text: 'Route each step.', pluginName: 'orc' })
  expect(loaded.text).toBe('Route each step.')
  await clock.settle()
  expect([...panes]).toEqual(['pulse-live'])
  expect(pulse().pane).toBe('full')

  // Loaded again after the person hid it: it stays hidden.
  await hide($)
  await $.skill.prompt({ skill: 'orc:orc', text: 'Route each step.', pluginName: 'orc' })
  expect([...panes]).toEqual([])

  // A /clear starts a chat that has not loaded it.
  await $.session.end({ ...END, reason: 'clear' })
  world.sessionId = 's-0002'
  await $.session.start(START)
  await $.turn.start(START_TURN)
  await clock.settle()
  expect([...panes]).toEqual([])
  expect(pulse('s-0002').pane).toBe('closed')
})

for (const agent of [undefined, 'tester:helper', 'orchestrator']) {
  test(`a session run as ${agent ?? 'no agent'} is as it was: no pane until /pulse-live`, async ($, on) => {
    const { clock, panes, pulse } = host($, on, { ...REPO, ...(agent === undefined ? {} : { agent }) })
    await $.session.start(START)
    await $.turn.start(START_TURN)
    await $.turn.complete({ ...TURN, turnId: 't2' })
    await clock.settle()
    expect([...panes]).toEqual([])
    expect(pulse().pane).toBe('closed')
  })
}

test('a pane nothing draws at the start is shown once a surface draws it', async ($, on) => {
  const { clock, panes, pulse, world } = host($, on, { ...REPO, agent: ORC, unplaced: 'no-surface' })
  await $.session.start(START)
  await clock.settle()
  // Open in the engine, but on no screen: the record says so, and the row stays.
  expect([...panes]).toEqual(['pulse-live'])
  expect(pulse().pane).toBe('closed')
  expect(await rowOn($)).toMatch(/^◆ lumen/)

  delete world.unplaced
  await $.turn.start(START_TURN)
  await clock.settle()
  expect(pulse().pane).toBe('full')
  expect(await rowOn($)).toBe('')
})

// Managed settings can put a hook ahead of this mod's `skill.prompt` that
// answers without passing it on: orc's skill loaded by the Skill tool, or
// typed as `/orc:orc`, opens the pane all the same.
test("orc's skill loaded by the Skill tool opens the pane, with skill.prompt never heard", async ($, on) => {
  const { clock, panes, pulse } = host($, on, REPO)
  await $.session.start(START)
  await clock.settle()

  // Another skill, and orc's loaded by a subagent, are not the chat's.
  await $.tool.call({ tool: 'Skill', skill: 'review' } as never)
  await $.tool.call({ tool: 'Skill', skill: 'orc' } as never)
  await $.tool.call({ tool: 'Skill', skill: 'orc:orc', agentId: 'a1' } as never)
  await clock.settle()
  expect([...panes]).toEqual([])

  // The call's own answer passes through untouched.
  const loaded = await $.tool.call({ tool: 'Skill', skill: 'orc:orc' } as never)
  expect(loaded).toEqual({ result: {} })
  await clock.settle()
  expect([...panes]).toEqual(['pulse-live'])
  expect(pulse().pane).toBe('full')

  // Loaded again after the person hid it: it stays hidden.
  await hide($)
  await $.tool.call({ tool: 'Skill', skill: 'orc:orc' } as never)
  await clock.settle()
  expect([...panes]).toEqual([])
})

test("the person's own /orc:orc opens the pane, with skill.prompt never heard", async ($, on) => {
  const { clock, panes, pulse } = host($, on, REPO)
  await $.session.start(START)
  await $.prompt.submit({ text: '/review', command: { name: 'review', args: '' }, origin: TYPED, wait: false } as never)
  await clock.settle()
  expect([...panes]).toEqual([])

  await $.prompt.submit({ text: '/orc:orc', command: { name: 'orc:orc', args: '' }, origin: TYPED, wait: false } as never)
  await clock.settle()
  expect([...panes]).toEqual(['pulse-live'])
  expect(pulse().pane).toBe('full')
})

test('a /orc:orc the person did not send opens nothing', async ($, on) => {
  const { clock, panes } = host($, on, REPO)
  await $.session.start(START)
  for (const [origin, isMeta] of [
    [{ kind: 'plugin', name: 'other' }, undefined],
    [{ kind: 'peer' }, undefined],
    [undefined, true],
    // Not known to be theirs (pulse-live 0.6.4): no origin, an unclassified
    // one, a channel's relay.
    [undefined, undefined],
    [{ kind: 'unclassified' }, undefined],
    [{ kind: 'channel', server: 'slack' }, undefined],
  ] as const) {
    await $.prompt.submit({ text: '/orc:orc', command: { name: 'orc:orc', args: '' }, origin, isMeta, wait: false } as never)
  }
  await clock.settle()
  expect([...panes]).toEqual([])
})
