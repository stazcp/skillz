import { expect, test } from 'claude-code/testing'
import type { Plugin, TestBody } from 'claude-code/testing'

import { BOARD, PR, REPO, SESSION, START, STATUS, TURN, host } from './host'

const BAND = {
  plugin: 'pulse-live',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 80,
    scroll: { offset: 0, bodyRows: 10 },
    view: {},
  },
} as const
const PANE = {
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
const RUN = {
  origin: { kind: 'composer' },
  presentation: { isFullscreen: true, columns: 100 },
} as const
const END = { sessionId: SESSION, resume: {} as never } as const
const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const
// A board in the middle of its work, written as the turn ended.
const BUSY = {
  ...BOARD,
  steps: [
    { name: 'build', sym: '✔', fact: 'done' },
    { name: 'tests', sym: '✔', fact: '40 passing' },
    { name: 'browser', sym: '✔', fact: 'results load in 1s' },
    { name: 'review', sym: '✖', fact: 'results ignore the locale' },
    { name: 'PR', sym: '▶', fact: 'being raised' },
    { name: 'merge', sym: '·', fact: '—' },
  ],
  writtenAt: '2026-01-01T12:00:00Z',
}

type Engine = Parameters<TestBody>[0]

/** What the row reads as on a surface: its text, or '' when it is not drawn. */
const rowOn = async (
  $: Engine,
  props: { hasSurvey?: boolean; isWorking?: boolean; bodyColumns?: number } = {},
  surface: (typeof SURFACES)[number] = 'terminal',
) => {
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, ...props }, surface })
  const text = (await ui.find({ type: 'Box' }))?.text ?? ''
  await ui.unmount()

  return text
}

/** Every line the pane draws on a surface, top to bottom. */
const paneOn = async (
  $: Engine,
  props: { bodyColumns?: number; placement?: 'dock' | 'inline' | 'widget' } = {},
  surface: (typeof SURFACES)[number] = 'terminal',
) => {
  const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, ...props }, surface })
  const [, ...lines] = await ui.findAll({ type: 'Box' })
  const links = await ui.findAll({ type: 'Link' })
  await ui.unmount()

  return {
    lines: lines.map(line => line.text.trimEnd()),
    links: links.map(link => [link.text, link.props.href]),
  }
}

const toggle = ($: Engine) => $.command.run({ command: 'pulse-live', args: '', ...RUN })

test('the row shows the board: title, symbols counted, and the question', async ($, on) => {
  host(on, { ...REPO, board: JSON.stringify(BUSY) })

  // No record yet, no row.
  expect(await rowOn($)).toBe('')

  // There from the start, before any turn, and on every surface.
  await $.session.start(START)
  for (const surface of SURFACES) {
    expect(await rowOn($, {}, surface)).toBe(
      '◆ lumen  Search rework  ✔3 ▶1 ✖1 ·1  needs you: Fix locale here or later?',
    )
  }

  // A survey has the band to itself.
  expect(await rowOn($, { hasSurvey: true })).toBe('')
})

test('each turn end brings the row up to date, with no /pulse typed', async ($, on) => {
  const { world } = host(on, { ...REPO, board: JSON.stringify(BUSY) })

  await $.turn.complete(TURN)
  expect(await rowOn($)).toMatch(/✔3 ▶1 ✖1 ·1 {2}needs you: Fix locale/)

  // The board moved on during the next turn: nothing left to ask.
  world.board = JSON.stringify({
    ...BUSY,
    steps: BUSY.steps.map(step => ({ ...step, sym: '✔' })),
    needsYou: undefined,
  })
  await $.turn.complete(TURN)
  expect(await rowOn($)).toBe('◆ lumen  Search rework  ✔6')

  // With no steps, the queue is what is counted.
  world.board = JSON.stringify({ ...BOARD, steps: [], writtenAt: BUSY.writtenAt })
  await $.turn.complete(TURN)
  expect(await rowOn($)).toBe('◆ lumen  Search rework  ◆1 ·1  needs you: Fix locale here or later?')

  // A subagent's turn end is not the chat's: the row stays as it was.
  world.board = JSON.stringify(BUSY)
  await $.turn.complete({ ...TURN, agentId: 'a1' })
  expect(await rowOn($)).toMatch(/◆1 ·1/)
})

test('with no board the row is what code read for free', async ($, on) => {
  const { clock, world } = host(on, { status: STATUS, pr: JSON.stringify(PR), ghMs: 5_000 })

  // Git is there at once; the PR joins the row when `gh` answers.
  await $.session.start(START)
  expect(await rowOn($)).toBe('◆ lumen  feat/search  idle  2 agents out')
  await clock.advance(5_000)
  for (const surface of SURFACES) {
    expect(await rowOn($, {}, surface)).toBe('◆ lumen  feat/search  #12 ✔2/4  idle  2 agents out')
  }

  // While a turn runs the band says so, and the row with it.
  expect(await rowOn($, { isWorking: true })).toBe(
    '◆ lumen  feat/search  #12 ✔2/4  working  2 agents out',
  )

  // How the turn ended, and nobody out.
  world.agents = ['completed']
  await $.turn.complete({ ...TURN, reason: 'error' })
  expect(await rowOn($)).toBe('◆ lumen  feat/search  #12 ✔2/4  error')
  world.agents = ['running']
  await $.turn.complete({ ...TURN, reason: 'aborted', isAborted: true })
  expect(await rowOn($)).toBe('◆ lumen  feat/search  #12 ✔2/4  aborted  1 agent out')

  // A PR that is no longer open says how it ended, and one with no checks
  // is its number alone.
  world.agents = []
  world.pr = JSON.stringify({ ...PR, state: 'MERGED' })
  await clock.advance(61_000)
  await $.turn.complete(TURN)
  await clock.advance(5_000)
  expect(await rowOn($)).toBe('◆ lumen  feat/search  #12 merged  idle')
  world.pr = JSON.stringify({ ...PR, statusCheckRollup: [] })
  await clock.advance(61_000)
  await $.turn.complete(TURN)
  await clock.advance(5_000)
  expect(await rowOn($)).toBe('◆ lumen  feat/search  #12  idle')
})

test('outside git the row is the folder and the turn', async ($, on) => {
  const { world } = host(on, { agents: [] })

  await $.session.start(START)
  for (const surface of SURFACES) {
    expect(await rowOn($, {}, surface)).toBe('◆ lumen-wt  idle')
  }
  expect(await rowOn($, { isWorking: true })).toBe('◆ lumen-wt  working')

  world.agents = ['running', 'pending', 'waiting']
  await $.turn.complete(TURN)
  expect(await rowOn($)).toBe('◆ lumen-wt  idle  3 agents out')
})

test('a board that lags the record says how old it is', async ($, on) => {
  const { clock, world } = host(on, REPO)
  const aged = async (writtenAt: unknown) => {
    world.board = JSON.stringify({ ...BUSY, needsYou: undefined, writtenAt })
    await $.turn.complete(TURN)
    await clock.settle()

    return (await rowOn($)).replace('◆ lumen  Search rework  ✔3 ▶1 ✖1 ·1', '')
  }

  // The record is read at noon. Written within the minute, it is current.
  expect(await aged('2026-01-01T12:00:00Z')).toBe('')
  expect(await aged('2026-01-01T11:59:01Z')).toBe('')
  expect(await aged('2026-01-01T11:59:00Z')).toBe('  1m old')
  expect(await aged('2026-01-01T11:00:01Z')).toBe('  59m old')
  expect(await aged('2026-01-01T09:00:00Z')).toBe('  3h old')
  expect(await aged('2025-12-30T11:00:00Z')).toBe('  2d old')

  // With no time, one that does not read, or one from the future, nothing
  // is claimed.
  expect(await aged(undefined)).toBe('')
  expect(await aged('yesterday')).toBe('')
  expect(await aged('2026-01-02T12:00:00Z')).toBe('')

  // The age comes before the question, which is what is cut when room is short.
  world.board = JSON.stringify({ ...BUSY, writtenAt: '2026-01-01T11:48:00Z' })
  await $.turn.complete(TURN)
  expect(await rowOn($, { bodyColumns: 100 })).toBe(
    '◆ lumen  Search rework  ✔3 ▶1 ✖1 ·1  12m old  needs you: Fix locale here or later?',
  )
})

test('the row stays one row: long text is cut to the band, and kept on one line', async ($, on) => {
  const { world } = host(on, REPO)
  world.board = JSON.stringify({
    ...BUSY,
    title: `Search\nrework \u001b[31m${'and more '.repeat(10)}`,
    needsYou: { question: `Fix the locale\there,\n\nor ${'later '.repeat(30)}?`, answers: [] },
  })
  await $.turn.complete(TURN)

  for (const bodyColumns of [80, 40, 24]) {
    const row = await rowOn($, { bodyColumns })
    // Never past the band's edge; a space before the cut is given up.
    expect([bodyColumns - 1, bodyColumns]).toContain([...row].length)
    expect(row.endsWith('…')).toBe(true)
    expect(row).not.toMatch(/[\n\t\u001b]/)
  }
  // The title is held to 40 cells, so the question after it keeps some room.
  expect(await rowOn($, { bodyColumns: 80 })).toMatch(
    /^◆ lumen {2}Search rework \[31mand more and more and… {2}✔3 ▶1 ✖1 ·1 {2}needs you: Fix…$/,
  )

  // Width is what a terminal draws, not a count of characters: a wide
  // character is two cells, and a mark that joins another is none.
  world.board = JSON.stringify({
    ...BUSY,
    title: '検索を作り直す',
    needsYou: { question: 'cafe\u0301 をどうする?', answers: [] },
  })
  await $.turn.complete(TURN)
  // 9 cells of product, 14 of title, 11 of counts and the gaps leave two.
  expect(await rowOn($, { bodyColumns: 40 })).toBe('◆ lumen  検索を作り直す  ✔3 ▶1 ✖1 ·1  n…')
  expect(await rowOn($, { bodyColumns: 64 })).toBe(
    '◆ lumen  検索を作り直す  ✔3 ▶1 ✖1 ·1  needs you: cafe\u0301 をどうす…',
  )
  expect(await rowOn($, { bodyColumns: 65 })).toBe(
    '◆ lumen  検索を作り直す  ✔3 ▶1 ✖1 ·1  needs you: cafe\u0301 をどうする?',
  )

  // A band that says it has no room at all is drawn as a narrow one.
  expect(await rowOn($, { bodyColumns: 0 })).toBe('◆ lumen  検索を作り…')
})

test('/pulse-live shows the whole board in a pane, and hides it again', async ($, on) => {
  const { clock, panes, world } = host(on, { ...REPO, board: JSON.stringify(BUSY) })
  await $.session.start(START)
  await clock.settle()

  expect((await toggle($)).text).toBe('Pulse board shown. /pulse-live hides it.')
  expect([...panes]).toEqual(['pulse-live'])
  for (const surface of SURFACES) {
    const { lines, links } = await paneOn($, {}, surface)
    expect(lines).toEqual([
      '◆ lumen  Search rework',
      'feat/search · 2 changed · 2 ahead · #12 ✔2/4 · 2 agents out',
      '',
      '◆ Search   needs you  #12',
      '· Filters  queued',
      '',
      '✔ build    done',
      '✔ tests    40 passing',
      '✔ browser  results load in 1s',
      '✖ review   results ignore the locale',
      '▶ PR       being raised',
      '· merge    —',
      '',
      'Needs you: Fix locale here or later?',
      'here / later',
    ])
    // The references are links, to where the board and `gh` said.
    expect(links).toEqual([
      ['#12', PR.url],
      ['#12', BOARD.units[0]?.url],
    ])
  }

  // The same command hides it.
  expect((await toggle($)).text).toBe('Pulse board hidden.')
  expect([...panes]).toEqual([])

  // Closed by the person's own mark, it is shown again, not hidden twice.
  await toggle($)
  panes.clear()
  expect((await toggle($)).text).toBe('Pulse board shown. /pulse-live hides it.')
  expect([...panes]).toEqual(['pulse-live'])
  await toggle($)

  // Behind another plugin's pane, a tab nobody sees, it is brought back.
  await toggle($)
  world.isBehind = true
  expect((await toggle($)).text).toBe('Pulse board shown. /pulse-live hides it.')
  expect([...panes]).toEqual(['pulse-live'])
  expect((await toggle($)).text).toBe('Pulse board hidden.')

  // Where nothing draws a pane (a run with no screen), the answer says so,
  // each time: an undrawn pane is never "hidden".
  world.unplaced = 'no-surface'
  for (const _ of [1, 2]) {
    expect((await toggle($)).text).toBe('Pulse board opened, but nothing draws it here yet: no-surface')
    expect([...panes]).toEqual(['pulse-live'])
  }
})

test('the pane keeps up with the record, and sizes its tables to where it sits', async ($, on) => {
  const { clock, world } = host(on, { ...REPO, board: JSON.stringify(BUSY) })
  await $.turn.complete({ ...TURN, reason: 'error' })
  await clock.settle()

  // Narrow, as above the prompt of a small terminal: a name or a fact gives
  // way before a state does, the columns stay lined up, the question wraps.
  const narrow = await paneOn($, { bodyColumns: 24, placement: 'inline' })
  expect(narrow.lines).toEqual([
    '◆ lumen  Search rework',
    'feat/search · 2 changed · 2 ahead · #12 ✔2/4 · last turn error · 2 agents out',
    '',
    '◆ Search  needs you  #12',
    '· Filte…  queued',
    '',
    '✔ build    done',
    '✔ tests    40 passing',
    '✔ browser  results load…',
    '✖ review   results igno…',
    '▶ PR       being raised',
    '· merge    —',
    '',
    'Needs you: Fix locale here or later?',
    'here / later',
  ])

  // Columns line up by cells: a wide name takes two to a character.
  world.board = JSON.stringify({
    title: 'Wide',
    units: [
      { sym: '▶', ref: '#1', name: '検索機能', state: 'running' },
      { sym: '·', ref: '#2', name: 'Filters and more', state: 'queued' },
    ],
    steps: [],
    writtenAt: BUSY.writtenAt,
  })
  await $.turn.complete(TURN)
  expect((await paneOn($, { bodyColumns: 24, placement: 'inline' })).lines.slice(3)).toEqual([
    '▶ 検索機能   running  #1',
    '· Filters …  queued   #2',
  ])

  // An emoji is two cells wherever it sits in Unicode, and so is a plain
  // sign asked for as one; the board's own symbols stay one.
  world.board = JSON.stringify({
    title: 'Wide',
    units: [
      { sym: '✔', ref: '#1', name: '✅ done', state: 'merged' },
      { sym: '✖', ref: '#2', name: '⚠\ufe0f risk', state: 'failed' },
      { sym: '▶', ref: '#3', name: '🚀 ship', state: 'running' },
      { sym: '·', ref: '#4', name: '✔ plain', state: 'queued' },
    ],
    steps: [],
    writtenAt: BUSY.writtenAt,
  })
  await $.turn.complete(TURN)
  expect((await paneOn($)).lines.slice(3)).toEqual([
    '✔ ✅ done  merged   #1',
    '✖ ⚠\ufe0f risk  failed   #2',
    '▶ 🚀 ship  running  #3',
    '· ✔ plain  queued   #4',
  ])

  // A stale board says so under the facts, and a long one is capped.
  world.board = JSON.stringify({
    title: 'Sweep',
    units: Array.from({ length: 34 }, (_, i) => ({ sym: '·', name: `file ${i + 1}`, state: 'queued' })),
    steps: [],
    writtenAt: '2026-01-01T09:00:00Z',
  })
  await $.turn.complete(TURN)
  const long = await paneOn($)
  expect(long.lines.slice(0, 5)).toEqual([
    '◆ lumen  Sweep',
    'feat/search · 2 changed · 2 ahead · #12 ✔2/4 · 2 agents out',
    'board 3h old',
    '',
    '· file 1   queued',
  ])
  expect(long.lines.at(-2)).toBe('· file 30  queued')
  expect(long.lines.at(-1)).toBe('… 4 more')
  expect(long.links).toEqual([['#12', PR.url]])

  // Minimized to a widget on the desktop app, it is the row.
  const widget = await paneOn($, { placement: 'widget' }, 'desktop')
  expect(widget.lines).toEqual(['◆ lumen  Sweep  ·34  3h old'])
})

test('a link is only made of an address a surface is sure to open', async ($, on) => {
  const { world } = host(on, { status: STATUS })
  world.board = JSON.stringify({
    title: 'Links',
    units: [
      { sym: '▶', ref: '#1', url: 'https://github.com/acme/lumen/pull/1', name: 'One', state: 'running' },
      { sym: '·', ref: '#2', url: 'javascript:alert(1)', name: 'Two', state: 'queued' },
      { sym: '·', ref: '#3', url: 'https://example.com/a b\u0007', name: 'Three', state: 'queued' },
      { sym: '·', ref: '#4', name: 'Four', state: 'queued' },
    ],
  })
  await $.turn.complete(TURN)

  const { lines, links } = await paneOn($)
  expect(links).toEqual([['#1', 'https://github.com/acme/lumen/pull/1']])
  // The others keep their reference, as plain text.
  expect(lines.slice(3)).toEqual([
    '▶ One    running  #1',
    '· Two    queued   #2',
    '· Three  queued   #3',
    '· Four   queued   #4',
  ])
})

test('the pane with no board says so, and with no record says that', async ($, on) => {
  const { world } = host(on, { agents: [] })

  // Opened before anything was written.
  expect((await paneOn($)).lines).toEqual([
    'No pulse record for this chat. One is written at each turn end, though never in a hosted session.',
  ])

  // Outside git there is never a board, and little else to say.
  await $.turn.complete(TURN)
  expect((await paneOn($)).lines).toEqual([
    '◆ lumen-wt',
    '',
    'No board: pulse writes one when asked for /pulse inside a git repository.',
  ])

  // In a repository pulse has not printed one in yet.
  world.status = STATUS
  await $.turn.complete(TURN)
  expect((await paneOn($)).lines).toEqual([
    '◆ lumen',
    'feat/search · 2 changed · 2 ahead',
    '',
    'No board: pulse writes one when asked for /pulse inside a git repository.',
  ])

  // Minimized to a widget, the row: a pane is not told whether a turn is
  // running, so it never says `idle`, only an end that was not an answer.
  expect((await paneOn($, { placement: 'widget' }, 'desktop')).lines).toEqual(['◆ lumen  feat/search'])
  await $.turn.complete({ ...TURN, reason: 'aborted', isAborted: true })
  expect((await paneOn($, { placement: 'widget' }, 'desktop')).lines).toEqual([
    '◆ lumen  feat/search  last turn aborted',
  ])
})

// Stands for orc-ledger: another mod with a row of its own above the prompt.
const OTHER = {
  name: 'orc-ledger',
  register(on) {
    on('ui.render', { component: 'AbovePrompt' }, ($, e) => {
      const { Box, Text } = $.ui.resolve(e)

      return (
        <Box>
          <Text>◆ orc  cheap 1</Text>
        </Box>
      )
    })
  },
} satisfies Plugin

test("with another mod's row above the prompt, each draws its own", { plugins: [OTHER] }, async ($, on) => {
  host(on, { ...REPO, board: JSON.stringify(BUSY) })
  // The band's rows as the engine stacks them, top to bottom.
  const band = async () => {
    const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
    const boxes = (await ui.findAll({ type: 'Box' })).map(box => box.text)
    await ui.unmount()

    // With more than one row, the first Box is the stack that holds them.
    return boxes.length > 1 ? boxes.slice(1) : boxes
  }

  // Before this mod has a record, the other's row is all there is.
  expect(await band()).toEqual(['◆ orc  cheap 1'])

  // With one, both are there: neither answers for the other or takes its place.
  await $.turn.complete(TURN)
  expect(await band()).toEqual([
    '◆ lumen  Search rework  ✔3 ▶1 ✖1 ·1  needs you: Fix locale here or later?',
    '◆ orc  cheap 1',
  ])

  // And when this mod's row goes, the other's stays.
  await $.session.end({ ...END, reason: 'clear' })
  expect(await band()).toEqual(['◆ orc  cheap 1'])
})

test('a /clear takes the row away until the new chat has its record', async ($, on) => {
  const { clock, world, pulse } = host(on, { ...REPO, board: JSON.stringify(BUSY), ghMs: 5_000 })

  // The turn ends with `gh` still out, and the person clears the chat: the
  // process goes on under another id, with no start of its own.
  await $.turn.complete(TURN)
  expect(await rowOn($)).toMatch(/^◆ lumen/)
  await $.session.end({ ...END, reason: 'clear' })
  world.sessionId = 's-0002'
  expect(await rowOn($)).toBe('')

  // The old chat's `gh` answer is not the new chat's to draw or to record.
  await clock.advance(5_000)
  expect(await rowOn($)).toBe('')
  expect(pulse('s-0002')).toBeUndefined()

  // The new chat's first turn end brings its own.
  await $.turn.complete(TURN)
  await clock.settle()
  expect(await rowOn($)).toMatch(/^◆ lumen {2}Search rework/)
  expect(pulse('s-0002').auto.pr.number).toBe(12)

  // A resume is another chat too. Should the ended chat's id still answer
  // when `gh` comes back, its file takes the rewrite and the row does not.
  await clock.advance(61_000)
  await $.turn.complete(TURN)
  await $.session.end({ ...END, sessionId: 's-0002', reason: 'resume' })
  expect(await rowOn($)).toBe('')
  await clock.advance(5_000)
  expect(pulse('s-0002').updatedAt).toBe('2026-01-01T12:01:11.000Z')
  expect(await rowOn($)).toBe('')

  // Leaving is not another chat: the row stays to the end.
  world.sessionId = SESSION
  await $.turn.complete(TURN)
  await $.session.end({ ...END, reason: 'other' })
  expect(await rowOn($)).toMatch(/^◆ lumen/)
})

test('a drawing that is up redraws when the record changes', async ($, on) => {
  const { world } = host(on, { ...REPO, board: JSON.stringify(BUSY) })
  await $.turn.complete(TURN)

  // Both stay mounted across the turn end, as on a screen.
  const band = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await band.find({ type: 'Box' }))?.text).toMatch(/Search rework {2}✔3 ▶1 ✖1 ·1/)
  expect(await pane.find({ type: 'Text', text: /being raised/ })).toBeDefined()

  world.board = JSON.stringify({ ...BUSY, title: 'Search shipped', steps: [], needsYou: undefined })
  await $.turn.complete(TURN)
  expect((await band.find({ type: 'Box' }))?.text).toBe('◆ lumen  Search shipped  ◆1 ·1')
  expect(await pane.find({ type: 'Text', text: /being raised/ })).toBeUndefined()
  expect(await pane.find({ type: 'Text', text: /Search shipped/ })).toBeDefined()
  await band.unmount()
  await pane.unmount()
})

test('the row needs no disk, and a hosted session has none', async ($, on) => {
  const { world, writes } = host(on, { ...REPO, board: JSON.stringify(BUSY), isReadOnly: true })

  // A record the disk refuses is still drawn.
  expect((await $.turn.complete(TURN)).text).toBe('done')
  expect(writes.size).toBe(0)
  expect(await rowOn($)).toMatch(/^◆ lumen {2}Search rework/)

  // A hosted session reads nothing, so nothing new is drawn for it.
  await $.session.end({ ...END, reason: 'clear' })
  world.isHosted = true
  world.sessionId = 's-0002'
  await $.turn.complete(TURN)
  expect(await rowOn($)).toBe('')
})
