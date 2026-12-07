import { expect, test } from 'claude-code/testing'

import { bandOf, paneOf } from '../hooks/lines'
import type { Line, Span } from '../hooks/lines'
import type { PulseRecord } from '../types'

// The docked pane's layout, from the pane's own lines: where the context
// fill and cost sit, how the strip wraps, and how the tables share the
// width. Invented names only: this repository is public.

const HELD: PulseRecord = {
  v: 1,
  sessionId: 's',
  product: 'lumen',
  cwd: '/w',
  transcriptPath: '',
  updatedAt: '2026-01-01T12:03:00Z',
  auto: {
    branch: 'acme/lumen-search-ingress-work',
    dirty: 8,
    pr: { number: 51991, url: 'https://github.com/acme/lumen/pull/51991', state: 'merged', checks: '3/3' },
    turn: 'idle',
    agentsOut: 0,
    lastTurnAt: '2026-01-01T12:03:00Z',
  },
  usage: { contextPercent: 27, costUsd: 126.2 },
  board: {
    title: 'Ingress review',
    units: [
      { sym: '✔', ref: '#51314', name: 'Deployments page', state: 'merged Dec 3' },
      { sym: '✔', ref: '#51982', name: 'Skill readability', state: 'merged today' },
      { sym: '◆', ref: '#51315', name: 'Sandboxes page', state: 'draft, needs you' },
      { sym: '·', ref: '#52285', name: 'Evidence format follow-up', state: 'filed' },
    ],
    steps: [
      { sym: '✔', name: 'refresh on master', fact: 'claims re-checked after auth change' },
      { sym: '✔', name: "reviewer's 3 errors", fact: 'fixed and pushed' },
      { sym: '·', name: 'CI', fact: 'unknown since last push' },
      { sym: '◆', name: 'your review', fact: 'not started' },
    ],
    writtenAt: '2026-01-01T12:00:00Z',
  },
}

const textOf = (spans: readonly Span[]) => spans.map(span => span.text).join('')
const full = (width: number, held = HELD) => paneOf(held, { width, isCompact: false, isShort: false })

test('the context meter and the cost sit at the right of the head band, at any width the meter fits', () => {
  for (const width of [30, 60, 100]) {
    const [head] = full(width)
    expect(head?.isHead).toBe(true)
    expect(textOf(head?.trail ?? [])).toBe('ctx ▰▰▱▱▱▱▱▱ 27% · ~$126')
  }
  // Minimized too.
  const [compact] = paneOf(HELD, { width: 60, isCompact: true, isShort: false })
  expect(textOf(compact?.trail ?? [])).toBe('ctx ▰▰▱▱▱▱▱▱ 27% · ~$126')
  // Below 30 cells the figure stands for the meter.
  expect(textOf(full(29)[0]?.trail ?? [])).toBe('ctx 27% · ~$126')
  // The strip no longer carries them.
  expect(full(100).slice(1).some(line => /ctx|~\$/.test(textOf(line.spans)))).toBe(false)
})

test('the band cuts the title and shortens its hint before it touches the meter', () => {
  const head = full(100)[0] as Line
  expect(bandOf(head, 100, true)).toMatchObject({ control: 'full' })
  expect(textOf(bandOf(head, 100, true).spans)).toBe('◆ lumen  Ingress review')

  const tight = bandOf(head, 50, true)
  expect(tight.control).toBe('short')
  expect(textOf(tight.trail)).toBe('ctx ▰▰▱▱▱▱▱▱ 27% · ~$126')
  // 50 less the band's padding, the trail, the gap before it and the short hint.
  expect(textOf(tight.spans)).toBe('◆ lumen  Ingres…')

  const narrow = bandOf(head, 30, false)
  expect(narrow.control).toBe('none')
  expect(textOf(narrow.trail)).toBe('ctx ▰▰▱▱▱▱▱▱ 27% · ~$126')
})

test('a strip too long for one line wraps between its segments, never leaving a separator at an edge', () => {
  const strip = (width: number) =>
    full(width)
      .slice(1)
      .filter(line => line.spans.length > 0 && !textOf(line.spans).startsWith('─') && !/^[✔◆·]/.test(textOf(line.spans)))
      .map(line => textOf(line.spans))
  expect(strip(100)).toEqual(['acme/lumen-search-ingress-work │ 8 changed │ #51991 merged │ board 3m old'])
  expect(strip(60)).toEqual(['acme/lumen-search-ingress-work │ 8 changed │ #51991 merged', 'board 3m old'])
  for (const line of [...strip(60), ...strip(40), ...strip(30)]) {
    expect(line).not.toMatch(/^ ?│|│ ?$/)
  }
})

test("a step's name is whole while the fact column has room for it", () => {
  const lines = full(60)
  const steps = lines.slice(lines.findIndex(line => textOf(line.spans).startsWith('─ Steps')) + 1).map(line => textOf(line.spans).trimEnd())
  expect(steps).toEqual([
    '✔ refresh on master    claims re-checked after auth change',
    "✔ reviewer's 3 errors  fixed and pushed",
    '· CI                   unknown since last push',
    '◆ your review          not started',
  ])
  // Where both are long, the name keeps about 45% of the width and the fact the rest.
  const [long] = full(40, {
    ...HELD,
    board: { ...HELD.board!, units: [], steps: [{ sym: '▶', name: 'a step with a long long name', fact: 'and a fact that is long as well' }] },
  }).filter(line => line.spans[0]?.text.startsWith('▶'))
  expect(textOf(long?.spans ?? [])).toBe('▶ a step with a lon…  and a fact that i…')
})

test("a unit's name is whole while the state column has room for it", () => {
  const units = (width: number) =>
    full(width)
      .filter(line => line.isHead !== true && /^[✔◆·] /.test(textOf(line.spans)))
      .slice(0, 4)
      .map(line => textOf(line.spans).trimEnd())
  expect(units(60)).toEqual([
    '✔ Deployments page           merged Dec 3      #51314',
    '✔ Skill readability          merged today      #51982',
    '◆ Sandboxes page             draft, needs you  #51315',
    '· Evidence format follow-up  filed             #52285',
  ])
  // Narrow, a long state is not cut to its old cap while the name has room.
  const [unit] = full(50, {
    ...HELD,
    board: { ...HELD.board!, steps: [], units: [{ sym: '▶', ref: '#1', name: 'Paging', state: 'waiting on the second reviewer' }] },
  }).filter(line => line.spans[0]?.text.startsWith('▶'))
  expect(textOf(unit?.spans ?? [])).toBe('▶ Paging  waiting on the second reviewer  #1')
})

test('in a narrow pane a long name and a long state together stay inside the width, the reference last', () => {
  for (const width of [24, 29, 30, 35]) {
    const rows = full(width, {
      ...HELD,
      board: {
        ...HELD.board!,
        steps: [],
        units: [{ sym: '▶', ref: '#5131455', name: 'a unit with a long long name', state: 'waiting on the second reviewer' }],
      },
    })
      .filter(line => line.spans[0]?.text.startsWith('▶'))
      .map(line => textOf(line.spans))
    expect(rows).toHaveLength(1)
    expect([...(rows[0] ?? '')].length).toBeLessThanOrEqual(width)
    expect(rows[0]).toMatch(/ {2}#5131455$/)
  }
})

test('a name with nothing after it is whole while it fits', () => {
  const name = 'a unit whose name is long but fits'
  const [unit] = full(40, {
    ...HELD,
    board: { ...HELD.board!, steps: [], units: [{ sym: '▶', name, state: '' }] },
  }).filter(line => line.spans[0]?.text.startsWith('▶'))
  expect(textOf(unit?.spans ?? []).trimEnd()).toBe(`▶ ${name}`)
  const [step] = full(40, {
    ...HELD,
    board: { ...HELD.board!, units: [], steps: [{ sym: '▶', name, fact: '' }] },
  }).filter(line => line.spans[0]?.text.startsWith('▶'))
  expect(textOf(step?.spans ?? []).trimEnd()).toBe(`▶ ${name}`)
})
