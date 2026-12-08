import type { On } from 'claude-code'
import { mock } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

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
/** The sandbox's `$TMPDIR`, where pulse 0.6.0 keeps a chat's board; not this mod's own. */
export const TMP_DIR = '/private/var/folders/xy/abc123/T'
/** Where pulse 0.6.0 keeps a chat's board, and says it did. */
export const tmpOf = (sessionId = SESSION) => `${TMP_DIR}/pulse/${sessionId}.json`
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

/** One path as `ls -ldn` shows it; a link shows its own line, ending where it leads. */
export type Listed = { mode?: string; uid?: number; isLink?: boolean }

export type World = {
  env?: Record<string, string>
  /** What this chat's own `<git dir>/pulse/<id>.json` holds; absent for no file. */
  board?: string
  /** What `<git dir>/pulse.json`, the file a pulse before 0.5.0 shared per worktree, holds. */
  shared?: string
  /**
   * True to have each start and turn end that finds a board not yet written
   * this way run the main conversation's own pulse call first, which writes
   * it, as most tests of drawing and answering want. False, and only a pulse
   * call the test makes (`world.next` and a tool call) writes one.
   */
  byMain?: boolean
  /** What the next tool call carrying pulse's heredoc writes to this chat's board file. */
  next?: string
  /** The `/rename` lines the transcript holds, oldest first. */
  names?: string[]
  /** How long a tool call takes, on the test's clock. */
  callMs?: number
  /** How long a pulse call runs on once it has written the board (its `mv`, `echo`, `grep`). */
  tailMs?: number
  /**
   * What the next subagent call that is not a pulse call writes over this
   * chat's board file, `sneakMs` into it: a subagent's own Bash or Write
   * aimed there.
   */
  sneak?: string
  sneakMs?: number
  /** True for a pulse before 0.5.0, whose call writes the file the worktree's chats share. */
  shareOld?: boolean
  /** What `~/.claude/pulse/boards/<this chat's id>.json` holds; absent for no file. */
  loose?: string
  /**
   * True for pulse 0.6.0, whose call writes `$TMPDIR/pulse/<this chat's
   * id>.json` and prints where; `tmp` is what that file holds.
   */
  isTmp?: boolean
  tmp?: string
  /** Where pulse 0.6.0's call says it wrote, when not `tmpOf`: under the cache folder, say. */
  tmpAt?: string
  /** The folder the board's `pulse` folder is in, as `ls -ldn` shows it; the person's alone by default. */
  tmpBase?: Listed
  /** The board's `pulse` folder as `ls -ldn` shows it; the person's alone by default. */
  tmpDir?: Listed
  /** The board file as `ls -ldn` shows it; a plain file of the person's own by default. */
  tmpFile?: Listed
  /** What `id -u` answers: the person's user id. */
  uid?: number
  /** What a pulse 0.6.0 call prints in place of its own `pulse-board:` line. */
  printed?: string
  /** What the engine's `$.session.usage()` answers; absent for an engine with no such call. */
  usage?: { context?: { tokens?: number; window: number; percent?: number }; cost?: { usd: number } }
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
export const host = (test$: Parameters<TestBody>[0], on: On, given: World = {}) => {
  // A copy, so what one test changes is not what the next one starts from.
  const world = { ...given }
  const writes = new Map<string, string>()
  if (world.record !== undefined) writes.set(FILE, world.record)
  const asked: string[][] = []
  const clock = mock.clock(on, { now: NOON })
  mock.env(on, { HOME, ...world.env })
  // The engine's own list of this mod's panes, which a person's close empties too.
  const panes = new Set<string>()
  on('session.start', async (_, e) => (await byMain(), { cwd: e.cwd }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('session.state', (_, e) => ({ status: e.status }) as never)
  on('session.measure', (_, e) => ({ changed: e.changed }))
  // Every prompt a plugin submitted, as the session would take it.
  const prompts: { text: string; origin: unknown }[] = []
  let promptedAt = -1
  on('prompt.submit', (_, e) => {
    promptedAt = clock.now()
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
  on('turn.complete', async (_, e) => (e.agentId === undefined && (await byMain()), { text: e.answer }))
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
  on('session.usage', () => (world.usage === undefined ? { deny: 'no such call' } : { value: world.usage }) as never)
  on('agent.list', () => ({
    value: (world.agents ?? ['running', 'waiting', 'idle', 'completed']).map(status => ({
      status,
    })) as never,
  }))
  // The main conversation's own pulse call, writing `text` as this chat's board.
  const says = async (text: string | undefined) => {
    // Outside git, the file under the home folder.
    if (world.isTmp === true) world.tmp = undefined
    else if (world.status === undefined) world.loose = undefined
    else if (world.shareOld === true) world.shared = undefined
    else world.board = undefined
    world.next = text
    // A board is written after the prompt it follows, never in the same instant.
    if (clock.now() <= promptedAt) await clock.advance(1)
    await test$.tool.call({ tool: 'Bash', command: pulseOf(text) } as never)
  }
  let said: string | undefined
  const byMain = async () => {
    const board = world.isTmp === true ? world.tmp : world.status === undefined ? world.loose : world.board
    if (world.byMain !== true || board === undefined || board === said) return
    said = board
    await says(said)
  }
  const read: string[] = []
  // Where this chat's board is under tmp, and its folder.
  const tmpAtOf = () => world.tmpAt ?? tmpOf(world.sessionId ?? SESSION)
  const UID = 501
  /** `ls -ldn` of one path: the board file, its folder or that folder's parent; else none. */
  const lsOf = (path: string) => {
    if (world.isTmp !== true) return undefined
    const file = tmpAtOf()
    const dir = file.slice(0, file.lastIndexOf('/'))
    const base = dir.slice(0, dir.lastIndexOf('/'))
    const [kind, given] =
      path === file ? (['-rw-------', world.tmpFile] as const)
      : path === dir ? (['drwx------', world.tmpDir] as const)
      : path === base ? (['drwx------', world.tmpBase] as const)
      : []
    if (kind === undefined || (path === file && world.tmp === undefined)) return undefined
    const { mode = kind, uid = world.uid ?? UID, isLink = false } = given ?? {}

    return isLink
      ? `lrwxr-xr-x  1 ${uid}  20  20 Jan  1 12:00 ${path} -> ${HOME}/elsewhere`
      : `${mode}  1 ${uid}  20  96 Jan  1 12:00 ${path}`
  }
  on('fs.read', (_, e) => {
    read.push(e.path)
    const sessionId = world.sessionId ?? SESSION
    const loose = LOOSE.replace(SESSION, sessionId)
    const own = `${GIT_DIR}/pulse/${sessionId}.json`
    const text =
      e.path === tmpAtOf()
        ? world.tmp
        : e.path === own
        ? world.board
        : e.path === `${GIT_DIR}/pulse.json`
          ? world.shared
          : e.path === loose
            ? world.loose
            : writes.get(e.path)

    return text === undefined ? { deny: 'ENOENT' } : { value: text }
  })
  // What this chat's board file holds from now on.
  const put = (text: string) => {
    if (world.isTmp === true) world.tmp = text
    else if (world.status === undefined) world.loose = text
    else if (world.shareOld === true) world.shared = text
    else world.board = text
  }
  // A tool call: the pulse skill's, carrying its heredoc, writes `world.next`;
  // a subagent's other call writes `world.sneak`.
  on('tool.call', async (_, e) => {
    const command = (e as { command?: unknown }).command
    const isPulse = typeof command === 'string' && /<<-?\s*['"]?PULSE\b/.test(command)
    const [callMs, tailMs] = [world.callMs, isPulse ? world.tailMs : undefined]
    const sneak = !isPulse && e.agentId !== undefined ? world.sneak : undefined
    if (sneak !== undefined) world.sneak = undefined
    if (sneak !== undefined) {
      if (world.sneakMs !== undefined && world.sneakMs > 0) await clock.sleep(world.sneakMs)
      put(sneak)
    }
    if (callMs !== undefined && callMs > 0) await clock.sleep(callMs)
    if (isPulse && world.next !== undefined) {
      const isTmp = world.isTmp === true
      put(world.next)
      world.next = undefined
      if (tailMs !== undefined && tailMs > 0) await clock.sleep(tailMs)
      // Pulse 0.6.0 says where it wrote the board.
      if (isTmp) {
        const stdout = world.printed ?? `pulse-board: ${tmpAtOf()}\n`

        return { result: { stdout, stderr: '' } } as never
      }
    }

    return { result: {} } as never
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
    if (program === 'id' && args.join(' ') === '-u') return said(`${world.uid ?? UID}\n`)
    if (program === 'ls' && args[0] === '-ldn' && args[1] === '--') {
      const lines = args.slice(2).map(lsOf)
      // Like ls: every path it could list, and a failure when one is missing.
      const listed = lines.filter(line => line !== undefined)

      return lines.length > 0 && listed.length === lines.length ? said(`${listed.join('\n')}\n`) : said(undefined)
    }
    if (e.init?.cwd !== CWD) return said(undefined)
    if (program === 'grep') {
      const lines = (world.names ?? []).map(customTitle =>
        JSON.stringify({ type: 'custom-title', customTitle, sessionId: world.sessionId ?? SESSION }),
      )

      return said(args.at(-1) === TRANSCRIPT && lines.length > 0 ? `${lines.join('\n')}\n` : undefined)
    }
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
    says,
    /** Every path the mod has read, in order. */
    reads: () => [...read],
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

/** The pulse skill's own Bash call, carrying `text` in its heredoc as the board it writes. */
export const pulseOf = (text = '') => `cat > "$f" <<'PULSE'\n${text}\nPULSE`

export const REPO = { status: STATUS, pr: JSON.stringify(PR), board: JSON.stringify(BOARD), byMain: true }
