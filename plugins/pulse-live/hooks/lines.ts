import type { Color } from 'claude-code'

import type { Auto, Pr, PulseRecord, Step, Unit, Usage } from '../types'

/** A run of text in one style; with `href`, a link where the site draws them. */
export type Span = { text: string; color?: Color; isDim?: true; isBold?: true; href?: string }

/** One answer the board offers, as a button: its place among them, and its text on one line. */
export type Choice = { index: number; label: string }

/**
 * One line of the pane. A line that wraps is drawn whole; any other is cut
 * at the edge. The head line is drawn on a band of its own, where the pane's
 * own control sits; a line of choices is drawn as buttons; and a callout is
 * lines of its own in a frame, which stand out from the rest. The head's
 * `trail` is drawn at the band's right, before the pane's own control, and
 * is the last of it to be cut.
 */
export type Line = {
  spans: Span[]
  isWrapped?: true
  isHead?: true
  trail?: Span[]
  choices?: Choice[]
  callout?: Line[]
}

/** What became of the board's question: the answer sent for it, or why none was. */
export type Answered = { key: string; sent?: string; note?: string }

const MINUTE_MS = 60_000
const HOUR_MS = 3_600_000
const DAY_MS = 86_400_000
// A board written this long before the record's other facts were read is
// drawn with its age, so a summary that lags is seen to lag.
const LAG_MS = MINUTE_MS
// The longest a product or a title is in the row, so the question after it
// keeps some room.
const NAMED = 40
// The most rows of one table the pane draws beside the transcript, where
// there is room, and above the prompt, where there is not; and the widest
// its columns go.
const ROWS = 30
const SHORT = 3
// The longest an answer may be, in cells: one that would not show whole on
// its button is not offered.
const ANSWER = 40
const HINT = '/pulse-live to answer'
const WITHHELD = 'too long for a button, or not safe to send as a prompt.'
const REF = 10
// The share of a table's width its name column keeps where the column after
// it is long too; where that one is short, the name has the rest.
const NAME_SHARE = 0.45
const GAP = '  '
const NO_BOARD = 'No board: pulse writes one when asked for /pulse.'
// A context window this full is drawn in the warning colour, and this full in the error one.
const FILLING = 80
const FULL = 95
// The cells of the pane's context meter, `▰▰▱▱▱▱▱▱`, and the narrowest pane
// that draws it: a narrower one has the figure alone.
const METER = 8
const METERED = 30
// The cells the pane's own control takes at the right of its band, the gap
// before it counted, as `m: minimize` and as `m: −`; and the narrowest pane
// that has the room for one.
export const CONTROL = 13
const CONTROL_SHORT = 6
export const ROOMY = 40
// What parts the pane's facts, the context fill from the cost in the band,
// and what draws a section's rule.
const SEGMENT = ' │ '
const DOT = ' · '
const RULE = '─'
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

/** The cells some spans take, side by side. */
const spanned = (spans: readonly Span[]) => spans.reduce((cells, span) => cells + sized(span.text), 0)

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
  if (spanned(spans) <= width) return [...spans]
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
 * The turn: `working` while one runs, or how the last one ended. The site's
 * own word on whether one runs comes first (the band has one); where it has
 * none (a pane, `isWorking` undefined) the record's does, and an idle chat
 * is not remarked on.
 */
const turnOf = (turn: Auto['turn'], isWorking: boolean | undefined): Span | undefined => {
  const isRunning = isWorking ?? turn === 'working'
  if (isRunning) return { text: 'working', color: 'claude' }
  if (turn === 'idle' || turn === 'working') {
    return isWorking === undefined ? undefined : { text: 'idle', isDim: true }
  }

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

/**
 * The session's context fill and cost, as `ctx 42%` and `~$1.87`: the cost is
 * the engine's estimate, and says so. Whatever the record does not have is
 * left out.
 */
const usageSpans = (usage: Usage | undefined, isMetered = false): Span[][] => {
  const { contextPercent: percent, costUsd: usd } = usage ?? {}
  const color: Color | undefined =
    percent === undefined ? undefined : percent >= FULL ? 'error' : percent >= FILLING ? 'warning' : undefined
  const dollars = usd === undefined ? '' : usd < 100 ? usd.toFixed(2) : String(Math.round(usd))
  const hue = color === undefined ? {} : { color }

  return [
    ...(percent === undefined
      ? []
      : isMetered
        ? [meterOf(percent, color)]
        : [[{ text: `ctx ${percent}%`, ...hue }]]),
    ...(usd === undefined ? [] : [[{ text: `~$${dollars}`, isDim: true as const }]]),
  ]
}

/**
 * The context fill as a meter, `ctx ▰▰▱▱▱▱▱▱ 15%`: a fill under the warning
 * line is drawn green, and past it in the warning or error colour, as the
 * figure is. Any fill at all shows one cell.
 */
const meterOf = (percent: number, color: Color | undefined): Span[] => {
  const filled = Math.min(METER, Math.max(percent > 0 ? 1 : 0, Math.round((percent / 100) * METER)))

  return [
    { text: 'ctx ', isDim: true },
    { text: '▰'.repeat(filled), color: color ?? 'success' },
    { text: '▱'.repeat(METER - filled), isDim: true },
    { text: ` ${percent}%`, ...(color === undefined ? {} : { color }) },
  ]
}

/** A section's rule across the pane, its label at the left: `─ Queue ──────`. */
const ruleOf = (label: string, width: number): Line => ({
  spans: [
    { text: `${RULE} `, color: 'subtle' },
    { text: label, isDim: true, isBold: true },
    { text: ` ${RULE.repeat(Math.max(0, width - sized(label) - 3))}`, color: 'subtle' },
  ],
})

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
 * The chat's name as the person last set it, else the board's title, unless
 * it only says the product over again.
 */
const titleOf = (held: PulseRecord) => {
  const title = flat(held.name ?? held.board?.title ?? '')

  return title.toLowerCase() === flat(held.product).toLowerCase() ? '' : title
}

// An answer is sent as the person's own prompt, and the model wrote the
// list. So none is offered that could be more than the words on its button:
// one opening with `!` (a shell command), `/` (a slash command) or `#`, or
// holding anything a person cannot see or that moves what they do see: a
// control character, a line or paragraph separator, a format character (the
// marks that reorder text, zero-width ones, tags), a private-use or lone
// surrogate code point, or anything Unicode says to draw as nothing.
const UNSAFE =
  /^\s*[!/#]|[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Co}\p{Cs}\p{Default_Ignorable_Code_Point}]/u

/** The answers the board wrote that are not blank. */
const listed = (held: PulseRecord | null) =>
  (held?.board?.needsYou?.answers ?? []).filter(answer => answer.trim() !== '')

/**
 * The answers that may be sent: those the board wrote, less any that would
 * go out as more than the words a person reads on its button.
 */
export const offered = (held: PulseRecord | null) =>
  listed(held).filter(answer => !UNSAFE.test(answer) && sized(flat(answer)) <= ANSWER)

/** Names the board's question and its answers, so one that changed is told from one that did not. */
export const askedOf = (held: PulseRecord | null) => {
  const asked = held?.board?.needsYou

  return asked === undefined ? undefined : JSON.stringify([asked.question, asked.answers])
}

/** A text on one line and short enough for a button or a message: an answer whole, a question cut. */
export const labelOf = (text: string) => cut(flat(text), ANSWER)

/** The row to look at first: one waiting on the person, else failed, else running, else not done. */
const activeAt = (rows: readonly { sym: string }[]) => {
  const at = ['◆', '✖', '▶']
    .map(sym => rows.findIndex(row => row.sym === sym))
    .find(index => index >= 0)

  return at ?? Math.max(0, rows.findIndex(row => row.sym !== '✔'))
}

/**
 * The one row above the prompt. With a board: its title, its symbols
 * counted, its age when it lags, and the question it has for the person.
 * Without one: what code read for free. Where the question has answers to
 * pick from and `width` has the room, it ends in how to give one.
 *   ◆ lumen  Search rework  ✔3 ▶1 ✖1  needs you: Fix locale here or later?
 *   ◆ lumen  feat/search  #12 ✔2/3  idle  1 agent out
 */
export const rowOf = (held: PulseRecord, isWorking: boolean | undefined, width = 0): Span[] => {
  const { board } = held
  const gap: Span = { text: GAP }
  const usage = usageSpans(held.usage)
  if (board === undefined) {
    return joined([[headOf(held)], ...factsOf(held.auto, isWorking, false), ...usage], gap)
  }

  const title = cut(titleOf(held), NAMED)
  const counts = joined(countsOf(board.steps.length > 0 ? board.steps : board.units), { text: ' ' })
  const age = ageOf(held)
  const question = flat(board.needsYou?.question ?? '')
  const row = joined(
    [
      [headOf(held)],
      ...(title === '' ? [] : [[{ text: title }]]),
      ...(counts.length === 0 ? [] : [counts]),
      ...(age === undefined ? [] : [[{ text: age, isDim: true as const }]]),
      ...(question === ''
        ? []
        : [[{ text: 'needs you: ', color: 'warning', isBold: true as const }, { text: question }]]),
      // Last, so a row cut at its edge loses these before the question.
      ...usage,
    ],
    gap,
  )
  const hinted = [...row, gap, { text: HINT, isDim: true as const }]
  const fits = spanned(hinted) <= width

  return question !== '' && offered(held).length > 0 && fits ? hinted : row
}

/**
 * The rows of one table the pane draws, and a line for the rest. Where room
 * is short that is the row to look at first and the two after it.
 */
const capped = <Row extends { sym: string }>(
  rows: readonly Row[],
  isShort: boolean,
  drawn: (shown: readonly Row[]) => Line[],
): Line[] => {
  const most = isShort ? SHORT : ROWS
  const from = isShort ? Math.max(0, Math.min(activeAt(rows), rows.length - most)) : 0

  return [
    ...drawn(rows.slice(from, from + most)),
    ...(rows.length > most
      ? [{ spans: [{ text: `+${rows.length - most} more`, isDim: true as const }] }]
      : []),
  ]
}

/**
 * The queue table: symbol, name, state, and the reference, a link when it
 * has an address. The reference is last so that a terminal with no links of
 * its own, which spells the address out after it, leaves the columns alone.
 */
const unitsOf = (units: readonly Unit[], width: number, isShort: boolean): Line[] =>
  capped(units, isShort, shown => {
    const refs = widest(shown.map(unit => flat(unit.ref ?? '')), REF)
    const [names, states] = shared(
      shown.map(unit => flat(unit.name)),
      shown.map(unit => flat(unit.state)),
      width,
      width - 2 - GAP.length - (refs > 0 ? GAP.length + refs : 0),
    )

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

/**
 * How a table's name column and the column after it share `room` cells: the
 * name as wide as its longest, unless both will not fit, when it keeps the
 * rest after the other's longest or its share of the pane's `width`,
 * whichever is more, but never so much that the other has under 4 cells
 * (or under its longest, where that is less). The other is as wide as its
 * longest, or what is left; whatever is still too long is cut.
 */
const shared = (names: readonly string[], others: readonly string[], width: number, room: number) => {
  const longest = widest(names, room)
  const other = widest(others, room)
  const name = Math.max(
    4,
    Math.min(longest, room - Math.min(4, other), Math.max(Math.floor(width * NAME_SHARE), room - other)),
  )

  return [name, Math.min(other, Math.max(4, room - name))] as const
}

/** The steps table: symbol, step, fact. */
const stepsOf = (steps: readonly Step[], width: number, isShort: boolean): Line[] =>
  capped(steps, isShort, shown => {
    const [names, facts] = shared(
      shown.map(step => flat(step.name)),
      shown.map(step => flat(step.fact)),
      width,
      width - 2 - GAP.length,
    )

    return shown.map(step => ({
      spans: [
        { ...colored(step.sym), text: `${pad(cut(flat(step.sym), 1), 1)} ` },
        { text: pad(cut(flat(step.name), names), names) },
        { text: `${GAP}${cut(flat(step.fact), facts)}`, isDim: true as const },
      ],
    }))
  })

/**
 * The board's question and what answers it: a button for each answer it
 * offers, or the one already sent, and under them why a press sent nothing.
 */
const askedLines = (held: PulseRecord, answered: Answered | undefined): Line[] => {
  const asked = held.board?.needsYou
  if (asked === undefined) return []
  const was = answered?.key === askedOf(held) ? answered : undefined
  const choices = offered(held).map((answer, index) => ({ index, label: labelOf(answer) }))
  const withheld = listed(held).length - choices.length

  return [
    {
      spans: [{ text: 'Needs you: ', color: 'warning', isBold: true }, { text: flat(asked.question) }],
      isWrapped: true,
    },
    ...(was?.sent !== undefined
      ? [{ spans: [{ text: `sent: ${labelOf(was.sent)}`, color: 'success' }] }]
      : choices.length > 0
        ? [{ spans: [], choices }]
        : []),
    ...(withheld === 0
      ? []
      : [
          {
            spans: [
              {
                text: `${withheld} ${withheld === 1 ? 'answer' : 'answers'} not offered: ${WITHHELD}`,
                isDim: true as const,
              },
            ],
            isWrapped: true as const,
          },
        ]),
    ...(was?.note === undefined
      ? []
      : [{ spans: [{ text: was.note, color: 'warning' }], isWrapped: true as const }]),
  ]
}

/**
 * The segments of a strip, as many to a line as fit in `width`, parted by a
 * separator that never ends or starts a line. A segment wider than a line
 * has one of its own, cut at the edge.
 */
const stripOf = (segments: readonly Span[][], width: number): Line[] => {
  const lines: Span[][] = []
  for (const segment of segments) {
    const last = lines.at(-1)
    if (last !== undefined && spanned(last) + sized(SEGMENT) + spanned(segment) <= width) {
      last.push({ text: SEGMENT, isDim: true }, ...segment)
    } else {
      lines.push([...segment])
    }
  }

  return lines.map(spans => ({ spans }))
}

/** How the band draws its head: what is left of it, the trail, and the control as it has room for. */
export type Band = { spans: Span[]; trail: Span[]; control: 'full' | 'short' | 'none' }

/**
 * The head line laid out across a band `room` cells wide, a cell of padding
 * each side. The trail is kept whole; the pane's control is `m: minimize`
 * where the head fits beside it, else the short `m: −`; and the head is cut
 * to what is left. A pane narrower than `ROOMY` draws no control.
 */
export const bandOf = ({ spans, trail = [] }: Line, room: number, hasControl: boolean): Band => {
  const inner = room - 2
  const trailed = trail.length === 0 ? 0 : sized(GAP) + spanned(trail)
  const control = !hasControl ? 'none' : spanned(spans) + trailed + CONTROL <= inner ? 'full' : 'short'
  const taken = trailed + (control === 'full' ? CONTROL : control === 'short' ? CONTROL_SHORT : 0)

  return { spans: fit(spans, Math.max(0, inner - taken)), trail, control }
}

/** How the pane is to draw the board. */
export type Pane = {
  /** The cells its tables are sized to. */
  width: number
  /** True for the few lines of a minimized pane. */
  isCompact: boolean
  /** True where rows are scarce, above the prompt: tables are cut to what matters now. */
  isShort: boolean
  /** What became of the board's question, when a press or a command has tried to answer it. */
  answered?: Answered
  /** What became of the ask for a board `/pulse-live` made, while there is none. */
  asking?: string
}

/**
 * The board for the pane. Whole, top to bottom: product and title, what
 * code read for free, then the queue, the steps and the question as pulse
 * printed them, the question's answers as buttons. Minimized: the head with
 * the symbols counted, the row to look at first, and the question.
 */
export const paneOf = (
  held: PulseRecord,
  { width, isCompact, isShort, answered, asking }: Pane,
): Line[] => {
  const { board, auto } = held
  const blank: Line = { spans: [] }
  const title = titleOf(held)
  const age = ageOf(held)
  const head: Span[] = [
    headOf(held),
    ...(title === '' ? [] : [{ text: `${GAP}${title}`, isBold: true as const }]),
  ]
  // The context fill and cost stay at the band's right, where nothing else
  // moves them: the fill a meter wherever the pane is wide enough for one.
  const usage = joined(usageSpans(held.usage, width >= METERED), { text: DOT, isDim: true })
  const headLine = (spans: Span[]): Line => ({
    spans,
    isHead: true,
    ...(usage.length === 0 ? {} : { trail: usage }),
  })
  // A pane is not told whether a turn is running. Its facts are segments of
  // a strip, which wraps between them.
  const factLine = stripOf(
    [
      ...factsOf(auto, undefined, true),
      ...(age === undefined ? [] : [[{ text: `board ${age}`, isDim: true as const }]]),
    ],
    width,
  )
  if (board === undefined) {
    return [
      headLine(head),
      ...factLine,
      // An ask for a board says how it stands, minimized too; with none,
      // the whole pane says how to get one.
      ...(asking !== undefined
        ? [...(isCompact ? [] : [blank]), { spans: [{ text: asking, isDim: true as const }], isWrapped: true as const }]
        : isCompact
          ? []
          : [blank, { spans: [{ text: NO_BOARD, isDim: true as const }], isWrapped: true as const }]),
    ]
  }
  const asked = askedLines(held, answered)
  if (isCompact) {
    const counts = joined(countsOf(board.steps.length > 0 ? board.steps : board.units), { text: ' ' })
    const active = board.units[activeAt(board.units)]

    return [
      headLine(
        joined(
          [
            head,
            ...(counts.length === 0 ? [] : [counts]),
            ...(age === undefined ? [] : [[{ text: age, isDim: true as const }]]),
          ],
          { text: GAP },
        ),
      ),
      ...(active === undefined ? [] : unitsOf([active], width, true)),
      ...asked,
    ]
  }
  // Where rows are scarce the parts follow one another with no line between.
  // Beside the transcript each table has a labelled rule over it, and the
  // question is a callout, framed so it stands out.
  const rule = (label: string) => (isShort ? [] : [ruleOf(label, width)])

  return [
    headLine(head),
    ...factLine,
    ...(board.units.length === 0 ? [] : [...rule('Queue'), ...unitsOf(board.units, width, isShort)]),
    ...(board.steps.length === 0 ? [] : [...rule('Steps'), ...stepsOf(board.steps, width, isShort)]),
    ...(asked.length === 0 ? [] : isShort ? asked : [{ spans: [], callout: asked }]),
  ]
}
