/** One row of the board's queue table. */
export type Unit = { sym: string; ref?: string; url?: string; name: string; state: string }

/** One row of the active unit's steps table. */
export type Step = { name: string; sym: string; fact: string }

/**
 * What the pulse skill writes to `<git dir>/pulse.json`, or outside a git
 * repository to `~/.claude/pulse/boards/<session id>.json`: the board as printed.
 */
export type Board = {
  title: string
  units: Unit[]
  steps: Step[]
  needsYou?: { question: string; answers: string[] }
  /** When the skill wrote it, so a reader can show a board that lags `auto`. */
  writtenAt?: string
  /** The chat that wrote it. A record only ever carries its own chat's board. */
  sessionId?: string
}

/** The branch's PR as `gh` last told it; `checks` is `passed/total`. */
export type Pr = { number: number; url: string; state: string; checks: string }

/** What code reads at each turn end, for free. */
export type Auto = {
  branch?: string
  dirty?: number
  ahead?: number
  pr?: Pr
  /**
   * `working` while a turn runs; otherwise how the last one ended, `idle`
   * when it answered and at session start.
   */
  turn: 'idle' | 'working' | 'aborted' | 'error' | 'refusal'
  /** When the running turn started; only while `turn` is `working`. */
  turnStartedAt?: string
  agentsOut: number
  /** When the last turn ended; for a chat with no turn yet, when it started. */
  lastTurnAt: string
  /** When the chat ended: the person left, a /clear or a resume took its place. */
  endedAt?: string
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
  /**
   * How the pulse-live pane stands for this chat: `full` or `compact` while it
   * is on screen, `closed` otherwise, and once the chat or the mod has ended.
   */
  pane?: View
  board?: Board
}

/** How the pane stands: the whole board, a few lines of it, or not up. */
export type View = 'closed' | 'full' | 'compact'

/** `gh` answers by `<cwd>\n<branch>`, each with when it was asked. */
export type PrCache = Record<string, { at: number; pr: Pr | null }>

declare module 'claude-code' {
  interface PluginState {
    'pulse-live': {
      prCache: Shaped<PrCache>
      /** This chat's record as last written, which the row and the pane draw. */
      record: Shaped<PulseRecord | null>
      /** How the pane stands, kept for the session. */
      view: View
      /** True while a turn of the main conversation runs. */
      isWorking: boolean
      /** The answer sent for the board's question, or why a press sent none. */
      answered: Shaped<{ key: string; sent?: string; note?: string } | null>
      /** What became of the ask for a board `/pulse-live` made, while the chat has none. */
      asking: string | null
      /**
       * The chat whose pane this mod has opened on its own, or whose pane the
       * person has already opened or closed: it is not opened again for it.
       */
      autoOpened: string | null
      /** The chat in which the orc skill was loaded, which makes it an orc session. */
      orcSkill: string | null
    }
  }
}
