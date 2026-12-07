import { expect, test } from 'claude-code/testing'
import type { Plugin } from 'claude-code/testing'

import { BAND, BUSY, END, PANE, SURFACES, command, paneOn, rowOn, rule } from './draw'
import { BOARD, PR, REPO, SESSION, START, STATUS, TURN, host } from './host'

test('the row shows the board: title, symbols counted, and the question', async ($, on) => {
  host($, on, { ...REPO, board: JSON.stringify(BUSY) })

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
  const { world } = host($, on, { ...REPO, board: JSON.stringify(BUSY) })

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
  const { clock, world } = host($, on, { status: STATUS, pr: JSON.stringify(PR), ghMs: 5_000 })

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
  const { world } = host($, on, { agents: [] })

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
  const { clock, world } = host($, on, REPO)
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
  const { world } = host($, on, REPO)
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

test('/pulse-live shows the whole board in a pane, minimizes it, then hides it', async ($, on) => {
  const { clock, panes, world } = host($, on, { ...REPO, board: JSON.stringify(BUSY) })
  await $.session.start(START)
  await clock.settle()

  expect(await command($)).toBe('Pulse board shown. /pulse-live minimizes it.')
  expect([...panes]).toEqual(['pulse-live'])
  for (const surface of SURFACES) {
    const { lines, links, control, band, callout } = await paneOn($, {}, surface)
    // The head on a band, each table under a labelled rule, and the question
    // in a frame of the warning colour.
    expect(band).toBe('userMessageBackground')
    expect(callout).toBe('warning')
    expect(lines).toEqual([
      '◆ lumen  Search rework',
      'feat/search │ 2 changed │ 2 ahead │ #12 ✔2/4 │ 2 agents out',
      rule('Queue'),
      '◆ Search   needs you  #12',
      '· Filters  queued',
      rule('Steps'),
      '✔ build    done',
      '✔ tests    40 passing',
      '✔ browser  results load in 1s',
      '✖ review   results ignore the locale',
      '▶ PR       being raised',
      '· merge    —',
      'Needs you: Fix locale here or later?',
      // Each answer the board offers is a button, pressed by its digit.
      '[1: here]  [2: later]',
    ])
    // The references are links, to where the board and `gh` said.
    expect(links).toEqual([
      ['#12', PR.url],
      ['#12', BOARD.units[0]?.url],
    ])
    expect(control).toBe('minimize')
  }
  // While the pane is up it has all the row has, so the row is not drawn.
  expect(await rowOn($)).toBe('')

  // The same command minimizes it: the head with the symbols counted, the
  // row to look at first, and the question with its answers.
  expect(await command($)).toBe('Pulse board minimized. /pulse-live hides it.')
  expect([...panes]).toEqual(['pulse-live'])
  for (const surface of SURFACES) {
    const { lines, control, band, callout } = await paneOn($, {}, surface)
    // Its head keeps the band, and its question is not framed: a few lines.
    expect(band).toBe('userMessageBackground')
    expect(callout).toBeUndefined()
    expect(lines).toEqual([
      '◆ lumen  Search rework  ✔3 ▶1 ✖1 ·1',
      '◆ Search  needs you  #12',
      'Needs you: Fix locale here or later?',
      '[1: here]  [2: later]',
    ])
    expect(control).toBe('expand')
  }
  expect(await rowOn($)).toBe('')

  // And then hides it, and the row is back.
  expect(await command($)).toBe('Pulse board hidden.')
  expect([...panes]).toEqual([])
  expect(await rowOn($)).toMatch(/^◆ lumen {2}Search rework/)

  // Gone from the engine's list while minimized (the person's own close),
  // it is shown again, whole, not hidden a second time.
  await command($)
  await command($)
  panes.clear()
  expect(await command($)).toBe('Pulse board shown. /pulse-live minimizes it.')
  expect((await paneOn($)).control).toBe('minimize')

  // Behind another plugin's pane, a tab nobody sees, it is brought back.
  world.isBehind = true
  expect(await command($)).toBe('Pulse board shown. /pulse-live minimizes it.')
  expect([...panes]).toEqual(['pulse-live'])
  await command($)
  expect(await command($)).toBe('Pulse board hidden.')

  // Where nothing draws a pane (a run with no screen), the answer says so,
  // each time, and the row is left as it was.
  world.unplaced = 'no-surface'
  for (const _ of [1, 2]) {
    expect(await command($)).toBe('Pulse board opened, but nothing draws it here yet: no-surface')
    expect([...panes]).toEqual(['pulse-live'])
  }
  expect(await rowOn($)).toMatch(/^◆ lumen/)

  // Anything else after the command is not guessed at.
  expect(await command($, 'bigger')).toBe('Usage: /pulse-live, or /pulse-live answer <number or answer>')
})

test("the pane's own control minimizes and expands it", async ($, on) => {
  host($, on, { ...REPO, board: JSON.stringify(BUSY) })
  await $.turn.complete(TURN)
  await command($)

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Button', key: 'size' }))?.props).toMatchObject({ label: 'minimize', hotkey: 'm' })
  await ui.press({ key: 'size' })
  expect((await ui.find({ type: 'Button', key: 'size' }))?.props.label).toBe('expand')
  expect(await ui.find({ type: 'Text', text: /being raised/ })).toBeUndefined()
  await ui.press({ key: 'size' })
  expect(await ui.find({ type: 'Text', text: /being raised/ })).toBeDefined()
  await ui.unmount()

  // Minimized is where the command takes it from: next it hides.
  const again = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await again.press({ key: 'size' })
  await again.unmount()
  expect(await command($)).toBe('Pulse board hidden.')
})

test('above the prompt the whole board keeps to a dozen lines', async ($, on) => {
  const { world } = host($, on, REPO)
  const units = ['Search', 'Filters', 'Sorting', 'Paging', 'Export', 'Share'].map((name, i) => ({
    sym: i < 2 ? '✔' : i === 3 ? '▶' : '·',
    ref: `#${i + 12}`,
    name,
    state: i < 2 ? 'merged' : i === 3 ? 'running' : 'queued',
  }))
  world.board = JSON.stringify({ ...BUSY, units })
  await $.turn.complete(TURN)

  // Each table is the row to look at first and the two after it, with a
  // line for the rest, and no line is spent between the parts.
  const short = await paneOn($, { bodyColumns: 96, placement: 'inline' })
  // Its head keeps the band, and its question is not framed.
  expect(short.band).toBe('userMessageBackground')
  expect(short.callout).toBeUndefined()
  expect(short.lines).toEqual([
    '◆ lumen  Search rework',
    'feat/search │ 2 changed │ 2 ahead │ #12 ✔2/4 │ 2 agents out',
    '▶ Paging  running  #15',
    '· Export  queued   #16',
    '· Share   queued   #17',
    '+3 more',
    '✖ review  results ignore the locale',
    '▶ PR      being raised',
    '· merge   —',
    '+3 more',
    'Needs you: Fix locale here or later?',
    '[1: here]  [2: later]',
  ])

  // Beside the transcript there is room for all of it.
  const whole = await paneOn($, { bodyColumns: 60, placement: 'dock' })
  // Its question in a frame, with no line spent before it.
  expect(whole.lines).toHaveLength(18)
  expect(whole.lines.slice(3, 9)).toEqual([
    '✔ Search   merged   #12',
    '✔ Filters  merged   #13',
    '· Sorting  queued   #14',
    '▶ Paging   running  #15',
    '· Export   queued   #16',
    '· Share    queued   #17',
  ])

  // The row to look at first is one waiting on the person, before a failed
  // one, before a running one; with everything done, the top of the table.
  world.board = JSON.stringify({ ...BUSY, units: units.map((unit, i) => (i === 0 ? { ...unit, sym: '◆', state: 'needs you' } : unit)) })
  await $.turn.complete(TURN)
  expect((await paneOn($, { bodyColumns: 96, placement: 'inline' })).lines.slice(2, 6)).toEqual([
    '◆ Search   needs you  #12',
    '✔ Filters  merged     #13',
    '· Sorting  queued     #14',
    '+3 more',
  ])
  world.board = JSON.stringify({ ...BUSY, units: units.map(unit => ({ ...unit, sym: '✔', state: 'merged' })), steps: [] })
  await $.turn.complete(TURN)
  expect((await paneOn($, { bodyColumns: 96, placement: 'inline' })).lines.slice(2, 6)).toEqual([
    '✔ Search   merged  #12',
    '✔ Filters  merged  #13',
    '✔ Sorting  merged  #14',
    '+3 more',
  ])
})

test('a title that only repeats the product is said once', async ($, on) => {
  const { world } = host($, on, REPO)
  for (const title of ['lumen', ' Lumen ', '']) {
    world.board = JSON.stringify({ ...BUSY, title, needsYou: undefined })
    await $.turn.complete(TURN)
    expect(await rowOn($)).toBe('◆ lumen  ✔3 ▶1 ✖1 ·1')
    await command($)
    expect((await paneOn($)).lines[0]).toBe('◆ lumen')
    await command($)
    expect((await paneOn($)).lines[0]).toBe('◆ lumen  ✔3 ▶1 ✖1 ·1')
    await command($)
  }
  // A title that says more is kept.
  world.board = JSON.stringify({ ...BUSY, title: 'lumen search', needsYou: undefined })
  await $.turn.complete(TURN)
  expect(await rowOn($)).toBe('◆ lumen  lumen search  ✔3 ▶1 ✖1 ·1')
})

test('the pane keeps up with the record, and sizes its tables to where it sits', async ($, on) => {
  const { clock, world } = host($, on, { ...REPO, board: JSON.stringify(BUSY) })
  await $.turn.complete({ ...TURN, reason: 'error' })
  await clock.settle()

  // Narrow, as a slim dock: the strip wraps between its facts, a name up to
  // its share of the width is whole and what follows it gives way, the
  // columns stay lined up, the question wraps, and there is no room for the
  // pane's own control.
  const narrow = await paneOn($, { bodyColumns: 24 })
  expect(narrow.lines).toEqual([
    '◆ lumen  Search rework',
    'feat/search │ 2 changed',
    '2 ahead │ #12 ✔2/4',
    'last turn error',
    '2 agents out',
    rule('Queue', 24),
    '◆ Search   needs y…  #12',
    '· Filters  queued',
    rule('Steps', 24),
    '✔ build    done',
    '✔ tests    40 passing',
    '✔ browser  results load…',
    '✖ review   results igno…',
    '▶ PR       being raised',
    '· merge    —',
    'Needs you: Fix locale here or later?',
    '[1: here]  [2: later]',
  ])
  expect(narrow.control).toBeUndefined()

  // Columns line up by cells: a wide name takes two to a character.
  world.board = JSON.stringify({
    sessionId: SESSION,
    title: 'Wide',
    units: [
      { sym: '▶', ref: '#1', name: '検索機能', state: 'running' },
      { sym: '·', ref: '#2', name: 'Filters and more', state: 'queued' },
    ],
    steps: [],
    writtenAt: BUSY.writtenAt,
  })
  await $.turn.complete(TURN)
  expect((await paneOn($, { bodyColumns: 24 })).lines.slice(-2)).toEqual([
    '▶ 検索機能    runni…  #1',
    '· Filters a…  queued  #2',
  ])

  // An emoji is two cells wherever it sits in Unicode, and so is a plain
  // sign asked for as one; the board's own symbols stay one.
  world.board = JSON.stringify({
    sessionId: SESSION,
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

  // A stale board says so among the facts, and a long one is capped.
  world.board = JSON.stringify({
    sessionId: SESSION,
    title: 'Sweep',
    units: Array.from({ length: 34 }, (_, i) => ({ sym: '·', name: `file ${i + 1}`, state: 'queued' })),
    steps: [],
    writtenAt: '2026-01-01T09:00:00Z',
  })
  await $.turn.complete(TURN)
  const long = await paneOn($)
  expect(long.lines.slice(0, 5)).toEqual([
    '◆ lumen  Sweep',
    'feat/search │ 2 changed │ 2 ahead │ #12 ✔2/4 │ 2 agents out',
    'board 3h old',
    rule('Queue'),
    '· file 1   queued',
  ])
  expect(long.lines.at(-2)).toBe('· file 30  queued')
  expect(long.lines.at(-1)).toBe('+4 more')
  expect(long.links).toEqual([['#12', PR.url]])

  // Minimized to a widget on the desktop app, it is the row.
  const widget = await paneOn($, { placement: 'widget' }, 'desktop')
  expect(widget.lines).toEqual(['◆ lumen  Sweep  ·34  3h old'])
})

test('a link is only made of an address a surface is sure to open', async ($, on) => {
  const { world } = host($, on, { status: STATUS })
  world.board = JSON.stringify({
    sessionId: SESSION,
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
  const { world } = host($, on, { agents: [] })

  // Opened before anything was written.
  expect((await paneOn($)).lines).toEqual([
    'No pulse record for this chat. One is written at each turn end, though never in a hosted session.',
  ])

  // Outside git, with no board written, there is little else to say.
  await $.turn.complete(TURN)
  expect((await paneOn($)).lines).toEqual([
    '◆ lumen-wt',
    '',
    'No board: pulse writes one when asked for /pulse.',
  ])

  // In a repository pulse has not printed one in yet.
  world.status = STATUS
  await $.turn.complete(TURN)
  expect((await paneOn($)).lines).toEqual([
    '◆ lumen',
    'feat/search │ 2 changed │ 2 ahead',
    '',
    'No board: pulse writes one when asked for /pulse.',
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
  host($, on, { ...REPO, board: JSON.stringify(BUSY) })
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
  const { clock, world, pulse } = host($, on, { ...REPO, board: JSON.stringify(BUSY), ghMs: 5_000 })

  // The turn ends with `gh` still out, and the person clears the chat: the
  // process goes on under another id, with no start of its own.
  await $.turn.complete(TURN)
  expect(await rowOn($)).toMatch(/^◆ lumen {2}Search rework/)
  await $.session.end({ ...END, reason: 'clear' })
  world.sessionId = 's-0002'
  expect(await rowOn($)).toBe('')

  // The old chat's `gh` answer is not the new chat's to draw or to record.
  await clock.advance(5_000)
  expect(await rowOn($)).toBe('')
  expect(pulse('s-0002')).toBeUndefined()

  // The new chat's first turn brings its own row, from its start. The board
  // in the worktree is the old chat's, question and all, so it is not
  // carried over.
  await $.turn.start({ text: 'hello', turnId: 't2' })
  expect(await rowOn($, { isWorking: true })).toBe('◆ lumen  feat/search  #12 ✔2/4  working  2 agents out')
  await $.turn.complete(TURN)
  await clock.settle()
  expect(await rowOn($)).toBe('◆ lumen  feat/search  #12 ✔2/4  idle  2 agents out')
  expect('board' in pulse('s-0002')).toBe(false)

  // Until the new chat writes one of its own.
  world.board = JSON.stringify({ ...BUSY, sessionId: 's-0002', title: 'Filters' })
  await $.turn.complete(TURN)
  expect(await rowOn($)).toMatch(/^◆ lumen {2}Filters/)

  // A resume is another chat too. Should the ended chat's id still answer
  // when `gh` comes back, its record stays as it ended and the row stays away.
  await clock.advance(61_000)
  await $.turn.complete(TURN)
  await $.session.end({ ...END, sessionId: 's-0002', reason: 'resume' })
  expect(await rowOn($)).toBe('')
  await clock.advance(5_000)
  expect(pulse('s-0002')).toMatchObject({
    updatedAt: '2026-01-01T12:01:06.000Z',
    auto: { endedAt: '2026-01-01T12:01:06.000Z' },
  })
  expect(await rowOn($)).toBe('')

  // Leaving is not another chat: the row stays to the end.
  world.sessionId = SESSION
  world.board = JSON.stringify(BUSY)
  await $.turn.complete(TURN)
  await $.session.end({ ...END, reason: 'other' })
  expect(await rowOn($)).toMatch(/^◆ lumen {2}Search rework/)
})

test('a drawing that is up redraws when the record changes', async ($, on) => {
  const { world } = host($, on, { ...REPO, board: JSON.stringify(BUSY) })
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
  const { world, writes } = host($, on, { ...REPO, board: JSON.stringify(BUSY), isReadOnly: true })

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
