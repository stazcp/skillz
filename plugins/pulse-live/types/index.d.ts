/** One row of the board's queue table. */
export type Unit = { sym: string; ref?: string; url?: string; name: string; state: string }

/** One row of the active unit's steps table. */
export type Step = { name: string; sym: string; fact: string }

/** What the pulse skill writes to `<git dir>/pulse.json`: the board as printed. */
export type Board = {
  title: string
  units: Unit[]
  steps: Step[]
  needsYou?: { question: string; answers: string[] }
  /** When the skill wrote it, so a reader can show a board that lags `auto`. */
  writtenAt?: string
}

/** The branch's PR as `gh` last told it; `checks` is `passed/total`. */
export type Pr = { number: number; url: string; state: string; checks: string }

/** What code reads at each turn end, for free. */
export type Auto = {
  branch?: string
  dirty?: number
  ahead?: number
  pr?: Pr
  /** How the last turn ended; `idle` when it answered, and at session start. */
  turn: 'idle' | 'aborted' | 'error' | 'refusal'
  agentsOut: number
  lastTurnAt: string
  /**
   * Where the session runs inside the cmux terminal, so a reader can focus
   * it: cmux's own `CMUX_SURFACE_ID`, `CMUX_WORKSPACE_ID` and
   * `CMUX_SOCKET_PATH`. Absent outside cmux.
   */
  terminal?: { workspace?: string; surface: string; socket?: string }
}

/** One chat's record; `v` is bumped on any breaking change. */
export type PulseRecord = {
  v: 1
  sessionId: string
  product: string
  cwd: string
  /** The chat's transcript, the JSON Lines file Claude Code keeps, by its full path. */
  transcriptPath: string
  /** When the record was written: when `auto` was read. */
  updatedAt: string
  auto: Auto
  board?: Board
}

/** `gh` answers by `<cwd>\n<branch>`, each with when it was asked. */
export type PrCache = Record<string, { at: number; pr: Pr | null }>

declare module 'claude-code' {
  interface PluginState {
    'pulse-live': {
      prCache: Shaped<PrCache>
      /** This chat's record as last written, which the row and the pane draw. */
      record: Shaped<PulseRecord | null>
    }
  }
}
