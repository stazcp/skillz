import type { On } from 'claude-code'
import { mock } from 'claude-code/testing'

// What every test of this mod starts from: an invented repository and the
// stand-in for the engine and the machine. Invented names only: this
// repository is public.
export const HOME = '/home/tester'
export const CWD = '/work/lumen-wt'
export const GIT_DIR = '/work/lumen/.git/worktrees/lumen-wt'
export const SESSION = 's-0001'
export const FILE = `${HOME}/.claude/pulse/sessions/${SESSION}.json`
/** Where pulse keeps this chat's board outside a git repository. */
export const LOOSE = `${HOME}/.claude/pulse/boards/${SESSION}.json`
export const TRANSCRIPT = `${HOME}/.claude/projects/-work-lumen-wt/${SESSION}.jsonl`
export const NOON = Date.parse('2026-01-01T12:00:00Z')
export const START = { cwd: CWD, surface: 'terminal', isInteractive: true } as const
export const TURN = {
  answer: 'done',
  durationMs: 1,
  isAborted: false,
  turnId: 't1',
  reason: 'answer',
} as const
export const BOARD = {
  title: 'Search rework',
  units: [
    {
      sym: '◆',
      ref: '#12',
      url: 'https://github.com/acme/lumen/pull/12',
      name: 'Search',
      state: 'needs you',
    },
    { sym: '·', name: 'Filters', state: 'queued' },
  ],
  steps: [{ name: 'tests', sym: '✔', fact: '40 passing' }],
  needsYou: { question: 'Fix locale here or later?', answers: ['here', 'later'] },
  writtenAt: '2026-01-01T11:58:00Z',
  // The chat that wrote it: a record carries its own chat's board and no other's.
  sessionId: SESSION,
}
export const PR = {
  number: 12,
  url: 'https://github.com/acme/lumen/pull/12',
  state: 'OPEN',
  statusCheckRollup: [
    { conclusion: 'SUCCESS' },
    { state: 'SUCCESS' },
    { conclusion: 'FAILURE' },
    { conclusion: 'SKIPPED' },
    { conclusion: '', status: 'IN_PROGRESS' },
  ],
}
export const STATUS = '# branch.oid abc\n# branch.head feat/search\n# branch.ab +2 -0\n1 .M N... a.ts\n? b.ts\n'

export type World = {
  env?: Record<string, string>
  /** What `<git dir>/pulse.json` holds; absent for no file. */
  board?: string
  /** What `~/.claude/pulse/boards/<this chat's id>.json` holds; absent for no file. */
  loose?: string
  /** What `git status` prints; absent for a folder outside git. */
  status?: string
  /** What `gh pr view` prints; absent for a branch with no PR. */
  pr?: string
  /** True while `gh` cannot reach GitHub. */
  isOffline?: boolean
  /** How long `gh` takes to answer, on the test's clock. */
  ghMs?: number
  /** True for a git from before 2.31, which has no `--path-format`. */
  isOldGit?: boolean
  isHosted?: boolean
  /** True for a disk that refuses the record. */
  isReadOnly?: boolean
  /** The record an earlier run of this chat left on disk. */
  record?: string
  /** The chat's id, when it is not the first one: after a /clear, say. */
  sessionId?: string
  /** The status of each agent the session has; absent for two out, two not. */
  agents?: string[]
  /** Why no surface draws a pane that is opened; absent where one does. */
  unplaced?: string
  /** True while another plugin's pane is the one shown, this mod's a tab behind it. */
  isBehind?: boolean
  /** True while the session takes no prompt from a plugin. */
  isDeaf?: boolean
  /** How many more prompts the engine refuses outright before it takes one. */
  refusals?: number
  /** What the engine says the session is doing, where it says. */
  doing?: 'busy' | 'waiting' | 'idle'
  /** The agent the session runs as (`--agent`); absent for none. */
  agent?: string
}

/**
 * Stands in for the engine and the machine: git, gh, the disk, the clock, the
 * env. The world is read at each call, so a test changes it as it goes.
 */
export const host = (on: On, given: World = {}) => {
  // A copy, so what one test changes is not what the next one starts from.
  const world = { ...given }
  const writes = new Map<string, string>()
  if (world.record !== undefined) writes.set(FILE, world.record)
  const asked: string[][] = []
  const clock = mock.clock(on, { now: NOON })
  mock.env(on, { HOME, ...world.env })
  // The engine's own list of this mod's panes, which a person's close empties too.
  const panes = new Set<string>()
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('session.state', (_, e) => ({ status: e.status }) as never)
  // Every prompt a plugin submitted, as the session would take it.
  const prompts: { text: string; origin: unknown }[] = []
  on('prompt.submit', (_, e) => {
    if ((world.refusals ?? 0) > 0) {
      world.refusals = (world.refusals ?? 0) - 1
      throw new Error('refused')
    }
    if (world.isDeaf === true) return { drop: 'not now' }
    prompts.push({ text: e.text, origin: e.origin })

    return { text: e.text }
  })
  on('skill.prompt', (_, e) => ({ text: e.text }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', (_, e) => {
    // A pane newly opened comes to the front; one already open stays put.
    if (!panes.has(e.id)) world.isBehind = false
    panes.add(e.id)

    return {
      value:
        world.unplaced === undefined
          ? { isPlaced: true }
          : { isPlaced: false, reason: world.unplaced },
    }
  })
  on('ui.close', (_, e) => {
    panes.delete(e.id)

    return { value: undefined }
  })
  on('ui.panes', () => ({
    value: [...panes].map(id => ({
      id,
      title: id,
      isShown: world.unplaced === undefined && world.isBehind !== true,
      isFocused: false,
      isPlaced: world.unplaced === undefined,
    })),
  }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('session.id', () => ({ value: world.sessionId ?? SESSION }))
  on('session.cwd', () => ({ value: CWD }))
  on('session.info', () => ({
    value: {
      transcriptPath: TRANSCRIPT,
      isHosted: world.isHosted ?? false,
      // Only a newer engine says whether the session is busy.
      ...(world.doing === undefined ? {} : { state: { status: world.doing } }),
      ...(world.agent === undefined ? {} : { agentType: world.agent }),
    } as never,
  }))
  on('agent.list', () => ({
    value: (world.agents ?? ['running', 'waiting', 'idle', 'completed']).map(status => ({
      status,
    })) as never,
  }))
  on('fs.read', (_, e) => {
    const loose = LOOSE.replace(SESSION, world.sessionId ?? SESSION)
    const text =
      e.path === `${GIT_DIR}/pulse.json`
        ? world.board
        : e.path === loose
          ? world.loose
          : writes.get(e.path)

    return text === undefined ? { deny: 'ENOENT' } : { value: text }
  })
  on('fs.write', (_, e) => {
    if (world.isReadOnly === true) return { deny: 'EROFS' }
    writes.set(e.path, e.text)

    return { value: undefined }
  })
  on('process.run', async (_, e) => {
    asked.push([...e.argv])
    const said = (stdout: string | undefined, stderr = '') => ({
      value: {
        exitCode: stdout === undefined ? 1 : 0,
        stdout: stdout ?? '',
        stderr,
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    })
    const [program, ...args] = e.argv
    if (e.init?.cwd !== CWD) return said(undefined)
    if (program === 'gh') {
      // Asked about the branch by name, never whichever is checked out by now.
      if (args.join(' ') !== 'pr view feat/search --json number,url,state,statusCheckRollup') {
        return said(undefined, 'unknown command')
      }
      if (world.ghMs !== undefined) await clock.sleep(world.ghMs)
      if (world.isOffline === true) return said(undefined, 'error connecting to api.github.com')

      return said(world.pr, world.pr === undefined ? 'no pull requests found for branch "feat/search"' : '')
    }
    if (world.status === undefined) return said(undefined)
    if (args.includes('rev-parse')) {
      // An old git prints a flag it does not know back, and relative paths.
      return said(world.isOldGit === true ? '--path-format=absolute\n.git\n.git\n' : `${GIT_DIR}\n/work/lumen/.git\n`)
    }

    return said(args.includes('status') ? world.status : undefined)
  })

  return {
    world,
    clock,
    asked: (program: string) => asked.filter(argv => argv[0] === program).length,
    /** A chat's record as last written, or undefined when nothing wrote it. */
    pulse: (sessionId = SESSION) => {
      const text = writes.get(FILE.replace(SESSION, sessionId))

      return text === undefined ? undefined : JSON.parse(text)
    },
    writes,
    panes,
    prompts,
  }
}

export const REPO = { status: STATUS, pr: JSON.stringify(PR), board: JSON.stringify(BOARD) }
