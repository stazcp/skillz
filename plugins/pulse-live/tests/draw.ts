import type { TestBody } from 'claude-code/testing'

import { BOARD, SESSION } from './host'

// What the tests of the drawings share: the band and the pane as a surface
// mounts them, and how each reads once drawn.

export const BAND = {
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
export const PANE = {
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
export const RUN = {
  origin: { kind: 'composer' },
  presentation: { isFullscreen: true, columns: 100 },
} as const
export const END = { sessionId: SESSION, resume: {} as never } as const
export const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const
// A board in the middle of its work, written as the turn ended.
export const BUSY = {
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

export type Engine = Parameters<TestBody>[0]

/** What the row reads as on a surface: its text, or '' when it is not drawn. */
export const rowOn = async (
  $: Engine,
  props: { hasSurvey?: boolean; isWorking?: boolean; bodyColumns?: number } = {},
  surface: (typeof SURFACES)[number] = 'terminal',
) => {
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, ...props }, surface })
  const text = (await ui.find({ type: 'Box' }))?.text ?? ''
  await ui.unmount()

  return text
}

type Drawn = { type?: string; props?: Record<string, unknown>; children?: unknown[] }

/**
 * A drawn element as a person reads it: its texts, a link by its label, an
 * answer's button as `[1: here]`. The pane's own control is told apart.
 */
const read = (node: unknown): string => {
  if (typeof node === 'string') return node
  const { type, props = {}, children = [] } = (node ?? {}) as Drawn
  if (type === 'Link') return String(props.label)
  if (type === 'Button') return props.key === 'size' ? '' : `[${String(props.hotkey)}: ${String(props.label)}]`

  return children.map(read).join(type === 'Box' ? '  ' : '')
}

/** What the pane draws on a surface: every line top to bottom, its links, its own control. */
export const paneOn = async (
  $: Engine,
  props: { bodyColumns?: number; placement?: 'dock' | 'inline' | 'widget' } = {},
  surface: (typeof SURFACES)[number] = 'terminal',
) => {
  const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, ...props }, surface })
  const [, ...lines] = await ui.findAll({ type: 'Box' })
  const links = await ui.findAll({ type: 'Link' })
  const control = await ui.find({ type: 'Button', key: 'size' })
  await ui.unmount()

  return {
    lines: lines.map(line => read(line).trimEnd()),
    links: links.map(link => [link.text, link.props.href]),
    control: control?.props.label,
  }
}

/** `/pulse-live`, with whatever follows it. */
export const command = ($: Engine, args = '') =>
  $.command.run({ command: 'pulse-live', args, ...RUN }).then(ran => ran.text)

