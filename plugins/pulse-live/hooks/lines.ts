import type { Color } from 'claude-code'

import type { Auto, Pr, PulseRecord, Step, Unit } from '../types'

/** A run of text in one style; with `href`, a link where the site draws them. */
export type Span = { text: string; color?: Color; isDim?: true; isBold?: true; href?: string }

/** One line of the pane. A line that wraps is drawn whole; any other is cut at the edge. */
export type Line = { spans: Span[]; isWrapped?: true }

const MINUTE_MS = 60_000
const HOUR_MS = 3_600_000
const DAY_MS = 86_400_000
// A board written this long before the record's other facts were read is
// drawn with its age, so a summary that lags is seen to lag.
const LAG_MS = MINUTE_MS
// The longest a product or a title is in the row, so the question after it
// keeps some room.
const NAMED = 40
// The most rows of one table the pane draws, and the widest its columns go.
const ROWS = 30
const REF = 10
const STEP = 16
const STATE = 16
const GAP = '  '
const NO_BOARD = 'No board: pulse writes one when asked for /pulse inside a git repository.'
// The board's symbols in the order the row counts them, each in a theme
// colour so the drawing follows the person's theme.
const SYMBOLS: readonly (readonly [string, Color | undefined])[] = [
  ['✔', 'success'],
  ['▶', 'claude'],
  ['✖', 'error'],
  ['◆', 'warning'],
  ['·', undefined],
]
// The only address every surface is sure to open, in plain characters and
// within the length a link may hold.
const LINKED = /^https:\/\/[\x21-\x7e]{1,2000}$/

// What a terminal draws two cells wide: the East Asian wide and fullwidth
// blocks, and every character Unicode says is drawn as an emoji by default
// (✅ and ⏳ are; the board's own ✔ ▶ ✖ ◆ · are not).
const WIDE: readonly (readonly [number, number])[] = [
  [0x1100, 0x115f],
  [0x2e80, 0xa4cf],
  [0xac00, 0xd7a3],
  [0xf900, 0xfaff],
  [0xfe30, 0xfe4f],
  [0xff00, 0xff60],
  [0xffe0, 0xffe6],
  [0x20000, 0x3fffd],
]
const EMOJI = /^\p{Emoji_Presentation}$/u
// What takes no cell of its own: marks that join the character before them.
const JOINED = /^[\p{Mn}\p{Me}\u200b-\u200f\ufe00-\ufe0e]$/u
// The mark that asks for the character before it as an emoji, which widens
// one that is otherwise a single cell (⚠ then this is two).
const AS_EMOJI = '\ufe0f'

/**
 * The cells one character takes on a terminal, as near as a rule can say:
 * terminals differ at the edges, and the surface cuts a line at its own edge
 * whatever is counted here. Where it is unsure it counts more, never less.
 */
const cellsOf = (char: string) => {
  if (char === AS_EMOJI) return 1
  if (JOINED.test(char)) return 0
  if (EMOJI.test(char)) return 2
  const code = char.codePointAt(0) ?? 0

  return WIDE.some(([from, to]) => code >= from && code <= to) ? 2 : 1
}

/** The cells a text takes: its width as drawn, not its length. */
const sized = (text: string) => [...text].reduce((cells, char) => cells + cellsOf(char), 0)

/** As much of the start of `text` as fits in `room` cells. */
const head = (text: string, room: number) => {
  let cells = 0
  let kept = ''
  for (const char of text) {
    cells += cellsOf(char)
    if (cells > room) break
    kept += char
  }

  return kept
}

/** Text the model wrote, on one line: no control characters, no runs of spaces. */
const flat = (text: string) => text.replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, ' ').trim()

/** `text` in at most `room` cells, ending in an ellipsis when it is cut. */
const cut = (text: string, room: number) => {
  if (sized(text) <= room) return text

  return room <= 0 ? '' : `${head(text, room - 1)}…`
}

const pad = (text: string, room: number) => `${text}${' '.repeat(Math.max(0, room - sized(text)))}`

const widest = (texts: readonly string[], most: number) =>
  Math.min(most, Math.max(0, ...texts.map(sized)))

const colored = (sym: string): Span => {
  const color = SYMBOLS.find(([known]) => known === sym)?.[1]

  return { text: sym, ...(color === undefined ? {} : { color }) }
}

/** The spans in at most `width` cells: what crosses the edge ends in an ellipsis. */
export const fit = (spans: readonly Span[], width: number): Span[] => {
  if (spans.reduce((cells, span) => cells + sized(span.text), 0) <= width) return [...spans]
  const kept: Span[] = []
  // One cell is the ellipsis's.
  let room = Math.max(0, width - 1)
  for (const span of spans) {
    if (room <= 0) break
    const text = head(span.text, room)
    kept.push({ ...span, text })
    room -= sized(text)
  }
  const last = kept.at(-1)
  if (last === undefined) return []

  return [...kept.slice(0, -1), { ...last, text: `${last.text.trimEnd()}…` }]
}

/**
 * How old the board was when the record's other facts were read, once that
 * is long enough to say: `12m old`. A board with no time, or one from the
 * future, says nothing.
 */
const ageOf = ({ board, updatedAt }: PulseRecord) => {
  const lag = Date.parse(updatedAt) - Date.parse(board?.writtenAt ?? '')
  // Not a number when either time does not read.
  if (!(lag >= LAG_MS)) return undefined
  const [n, unit] =
    lag < HOUR_MS ? [lag / MINUTE_MS, 'm'] : lag < DAY_MS ? [lag / HOUR_MS, 'h'] : [lag / DAY_MS, 'd']

  return `${Math.floor(n)}${unit} old`
}

/** The PR as `#12 ✔2/3`: its checks while it is open, how it ended after. */
const prOf = (pr: Pr): Span[] => {
  const [passed, total] = pr.checks.split('/')
  const ref: Span = { text: `#${pr.number}`, ...(LINKED.test(pr.url) ? { href: pr.url } : {}) }
  if (pr.state !== 'open') return [ref, { text: ` ${flat(pr.state)}`, isDim: true }]
  if (total === undefined || total === '0') return [ref]

  return [ref, { text: ` ✔${pr.checks}`, ...(passed === total ? { color: 'success' } : {}) }]
}

/**
 * The turn. Where the site says whether one is running (the band does), it
 * is `working`, or how the last one ended. Where it does not (a pane),
 * `isWorking` is undefined and only what stays true during a turn is said:
 * how the last one ended, when it did not answer.
 */
const turnOf = (turn: Auto['turn'], isWorking: boolean | undefined): Span | undefined => {
  if (isWorking === true) return { text: 'working', color: 'claude' }
  if (turn === 'idle') return isWorking === undefined ? undefined : { text: turn, isDim: true }

  return {
    text: isWorking === undefined ? `last turn ${turn}` : turn,
    color: turn === 'aborted' ? 'warning' : 'error',
  }
}

/**
 * What code read for free, one group of spans to a fact: branch, PR, turn
 * and agents out; with `isFull` the changed files and commits ahead too.
 * Whatever the record does not have is left out, so outside git only the
 * turn and the agents are left.
 */
const factsOf = (auto: Auto, isWorking: boolean | undefined, isFull: boolean): Span[][] => {
  const turn = turnOf(auto.turn, isWorking)

  return [
    ...(auto.branch === undefined ? [] : [[{ text: flat(auto.branch) }]]),
    ...(isFull && (auto.dirty ?? 0) > 0 ? [[{ text: `${auto.dirty} changed` }]] : []),
    ...(isFull && (auto.ahead ?? 0) > 0 ? [[{ text: `${auto.ahead} ahead` }]] : []),
    ...(auto.pr === undefined ? [] : [prOf(auto.pr)]),
    ...(turn === undefined ? [] : [[turn]]),
    ...(auto.agentsOut > 0
      ? [[{ text: `${auto.agentsOut} agent${auto.agentsOut === 1 ? '' : 's'} out` }]]
      : []),
  ]
}

const joined = (groups: readonly Span[][], between: Span) =>
  groups.flatMap((group, i) => (i === 0 ? group : [between, ...group]))

/**
 * The board's symbols counted, as `✔3 ▶1 ✖1`: over the steps when the board
 * has them (the work in hand), over the queue when it does not.
 */
const countsOf = (rows: readonly { sym: string }[]) =>
  SYMBOLS.flatMap(([sym]) => {
    const n = rows.filter(row => row.sym === sym).length

    return n > 0 ? [[{ ...colored(sym), text: `${sym}${n}` }]] : []
  })

const headOf = (held: PulseRecord): Span => ({
  text: `◆ ${cut(flat(held.product), NAMED)}`,
  color: 'claude',
  isBold: true,
})

/**
 * The one row above the prompt. With a board: its title, its symbols
 * counted, its age when it lags, and the question it has for the person.
 * Without one: what code read for free.
 *   ◆ lumen  Search rework  ✔3 ▶1 ✖1  needs you: Fix locale here or later?
 *   ◆ lumen  feat/search  #12 ✔2/3  idle  1 agent out
 */
export const rowOf = (held: PulseRecord, isWorking: boolean | undefined): Span[] => {
  const { board } = held
  const gap: Span = { text: GAP }
  if (board === undefined) return joined([[headOf(held)], ...factsOf(held.auto, isWorking, false)], gap)

  const title = cut(flat(board.title), NAMED)
  const counts = joined(countsOf(board.steps.length > 0 ? board.steps : board.units), { text: ' ' })
  const age = ageOf(held)
  const question = flat(board.needsYou?.question ?? '')

  return joined(
    [
      [headOf(held)],
      ...(title === '' ? [] : [[{ text: title }]]),
      ...(counts.length === 0 ? [] : [counts]),
      ...(age === undefined ? [] : [[{ text: age, isDim: true as const }]]),
      ...(question === ''
        ? []
        : [[{ text: 'needs you: ', color: 'warning', isBold: true as const }, { text: question }]]),
    ],
    gap,
  )
}

/** As many rows as the pane draws of one table, and a line for the rest. */
const capped = <Row>(rows: readonly Row[], drawn: (shown: readonly Row[]) => Line[]): Line[] => [
  ...drawn(rows.slice(0, ROWS)),
  ...(rows.length > ROWS
    ? [{ spans: [{ text: `… ${rows.length - ROWS} more`, isDim: true as const }] }]
    : []),
]

/**
 * The queue table: symbol, name, state, and the reference, a link when it
 * has an address. The reference is last so that a terminal with no links of
 * its own, which spells the address out after it, leaves the columns alone.
 */
const unitsOf = (units: readonly Unit[], width: number): Line[] =>
  capped(units, shown => {
    const refs = widest(shown.map(unit => flat(unit.ref ?? '')), REF)
    const states = widest(shown.map(unit => flat(unit.state)), STATE)
    const taken = 2 + GAP.length + states + (refs > 0 ? GAP.length + refs : 0)
    const names = Math.max(4, Math.min(widest(shown.map(unit => flat(unit.name)), width), width - taken))

    return shown.map(unit => {
      const ref = cut(flat(unit.ref ?? ''), refs)
      const href = unit.url !== undefined && LINKED.test(unit.url) ? unit.url : undefined
      const state = cut(flat(unit.state), states)

      return {
        spans: [
          { ...colored(unit.sym), text: `${pad(cut(flat(unit.sym), 1), 1)} ` },
          { text: pad(cut(flat(unit.name), names), names) },
          { text: `${GAP}${ref === '' ? state : pad(state, states)}`, isDim: true as const },
          ...(ref === '' ? [] : [{ text: GAP }, { text: ref, ...(href === undefined ? {} : { href }) }]),
        ],
      }
    })
  })

/** The steps table: symbol, step, fact. */
const stepsOf = (steps: readonly Step[], width: number): Line[] =>
  capped(steps, shown => {
    const names = widest(shown.map(step => flat(step.name)), STEP)
    const facts = Math.max(4, width - 2 - names - GAP.length)

    return shown.map(step => ({
      spans: [
        { ...colored(step.sym), text: `${pad(cut(flat(step.sym), 1), 1)} ` },
        { text: pad(cut(flat(step.name), names), names) },
        { text: `${GAP}${cut(flat(step.fact), facts)}`, isDim: true as const },
      ],
    }))
  })

/**
 * The whole board for the pane, top to bottom: product and title, what code
 * read for free, then the queue, the steps and the question as pulse printed
 * them. Each table is sized to `width` cells.
 */
export const paneOf = (held: PulseRecord, width: number): Line[] => {
  const { board, auto } = held
  const blank: Line = { spans: [] }
  const title = flat(board?.title ?? '')
  const age = ageOf(held)
  // A pane is not told whether a turn is running.
  const facts = joined(factsOf(auto, undefined, true), { text: ' · ', isDim: true })
  const top: Line[] = [
    {
      spans: [headOf(held), ...(title === '' ? [] : [{ text: `${GAP}${title}`, isBold: true as const }])],
    },
    ...(facts.length === 0 ? [] : [{ spans: facts, isWrapped: true as const }]),
  ]
  if (board === undefined) {
    return [
      ...top,
      blank,
      { spans: [{ text: NO_BOARD, isDim: true }], isWrapped: true },
    ]
  }
  const asked = board.needsYou
  const answers = (asked?.answers ?? []).map(flat).filter(answer => answer !== '')

  return [
    ...top,
    ...(age === undefined ? [] : [{ spans: [{ text: `board ${age}`, isDim: true as const }] }]),
    ...(board.units.length === 0 ? [] : [blank, ...unitsOf(board.units, width)]),
    ...(board.steps.length === 0 ? [] : [blank, ...stepsOf(board.steps, width)]),
    ...(asked === undefined
      ? []
      : [
          blank,
          {
            spans: [
              { text: 'Needs you: ', color: 'warning', isBold: true as const },
              { text: flat(asked.question) },
            ],
            isWrapped: true as const,
          },
          ...(answers.length === 0
            ? []
            : [{ spans: [{ text: answers.join(' / '), isDim: true as const }], isWrapped: true as const }]),
        ]),
  ]
}
