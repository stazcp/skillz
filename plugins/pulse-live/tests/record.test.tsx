import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

// Invented names only: this repository is public.
const HOME = '/home/tester'
const CWD = '/work/lumen-wt'
const GIT_DIR = '/work/lumen/.git/worktrees/lumen-wt'
const SESSION = 's-0001'
const FILE = `${HOME}/.claude/pulse/sessions/${SESSION}.json`
const TRANSCRIPT = `${HOME}/.claude/projects/-work-lumen-wt/${SESSION}.jsonl`
const NOON = Date.parse('2026-01-01T12:00:00Z')
const START = { cwd: CWD, surface: 'terminal', isInteractive: true } as const
const TURN = {
  answer: 'done',
  durationMs: 1,
  isAborted: false,
  turnId: 't1',
  reason: 'answer',
} as const
const BOARD = {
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
}
const PR = {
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
const STATUS = '# branch.oid abc\n# branch.head feat/search\n# branch.ab +2 -0\n1 .M N... a.ts\n? b.ts\n'

type World = {
  env?: Record<string, string>
  /** What `<git dir>/pulse.json` holds; absent for no file. */
  board?: string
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
}

/**
 * Stands in for the engine and the machine: git, gh, the disk, the clock, the
 * env. The world is read at each call, so a test changes it as it goes.
 */
const host = (on: On, given: World = {}) => {
  // A copy, so what one test changes is not what the next one starts from.
  const world = { ...given }
  const writes = new Map<string, string>()
  if (world.record !== undefined) writes.set(FILE, world.record)
  const asked: string[][] = []
  const clock = mock.clock(on, { now: NOON })
  mock.env(on, { HOME, ...world.env })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('session.id', () => ({ value: world.sessionId ?? SESSION }))
  on('session.cwd', () => ({ value: CWD }))
  on('session.info', () => ({
    value: { transcriptPath: TRANSCRIPT, isHosted: world.isHosted ?? false },
  }))
  on('agent.list', () => ({
    value: [{ status: 'running' }, { status: 'waiting' }, { status: 'idle' }, { status: 'completed' }] as never,
  }))
  on('fs.read', (_, e) => {
    const text = e.path === `${GIT_DIR}/pulse.json` ? world.board : writes.get(e.path)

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
  }
}

const REPO = { status: STATUS, pr: JSON.stringify(PR), board: JSON.stringify(BOARD) }

test('a turn end writes the board and the free facts to one file per chat', async ($, on) => {
  const { clock, pulse, writes } = host(on, {
    ...REPO,
    env: { CMUX_WORKSPACE_ID: 'ws-1', CMUX_SURFACE_ID: 'sf-1' },
  })

  // The turn's own result passes through untouched.
  expect((await $.turn.complete(TURN)).text).toBe('done')
  await clock.settle()

  // The whole record, as a reader is promised it: `v: 1`.
  expect(pulse()).toEqual({
    v: 1,
    sessionId: SESSION,
    // The main checkout's folder, not the worktree's.
    product: 'lumen',
    cwd: CWD,
    transcriptPath: TRANSCRIPT,
    updatedAt: '2026-01-01T12:00:00.000Z',
    auto: {
      branch: 'feat/search',
      dirty: 2,
      ahead: 2,
      // Two of four passed: the skipped check is not counted, the running one is.
      pr: { number: 12, url: PR.url, state: 'open', checks: '2/4' },
      turn: 'idle',
      // Running and waiting are out; idle and ended are not.
      agentsOut: 2,
      lastTurnAt: '2026-01-01T12:00:00.000Z',
      terminal: { workspace: 'ws-1', surface: 'sf-1' },
    },
    board: BOARD,
  })
  expect([...writes.keys()]).toEqual([FILE])
  expect(writes.get(FILE)?.endsWith('}\n')).toBe(true)
})

test('nothing waits for gh: the record is there first, and the PR joins it', async ($, on) => {
  const { clock, pulse } = host(on, { ...REPO, ghMs: 5_000 })

  // Start and turn end both come back while `gh` is still out.
  expect(await $.session.start(START)).toEqual({ cwd: CWD })
  expect((await $.turn.complete(TURN)).text).toBe('done')
  expect(pulse().auto.branch).toBe('feat/search')
  expect('pr' in pulse().auto).toBe(false)

  // Its answer writes the record again, the turn's end left as it was.
  await clock.advance(5_000)
  expect(pulse().auto.pr).toEqual({ number: 12, url: PR.url, state: 'open', checks: '2/4' })
  expect(pulse().auto.lastTurnAt).toBe('2026-01-01T12:00:00.000Z')
  expect(pulse().updatedAt).toBe('2026-01-01T12:00:05.000Z')
})

test('gh is asked at most once a minute however fast the turns come', async ($, on) => {
  const { asked, clock, pulse } = host(on, REPO)

  await $.session.start(START)
  await $.turn.complete(TURN)
  await clock.advance(30_000)
  await $.turn.complete(TURN)
  await clock.settle()
  expect(asked('gh')).toBe(1)
  // The answer held is still in the record, and git is read every time.
  expect(pulse().auto.pr.checks).toBe('2/4')
  expect(pulse().updatedAt).toBe('2026-01-01T12:00:30.000Z')

  await clock.advance(31_000)
  await $.turn.complete(TURN)
  await clock.settle()
  expect(asked('gh')).toBe(2)
})

test('a branch with no PR has no pr, and a gh that fails keeps the last answer', async ($, on) => {
  const { asked, clock, pulse, world } = host(on, { status: STATUS })

  await $.turn.complete(TURN)
  await $.turn.complete(TURN)
  await clock.settle()
  // No PR is an answer too, held for the minute.
  expect(asked('gh')).toBe(1)
  expect(pulse().auto.branch).toBe('feat/search')
  expect('pr' in pulse().auto).toBe(false)
  expect('board' in pulse()).toBe(false)

  world.pr = JSON.stringify(PR)
  await clock.advance(61_000)
  await $.turn.complete(TURN)
  await clock.settle()
  expect(pulse().auto.pr.number).toBe(12)

  // Offline, or answered with something that does not read as a PR, the PR
  // does not vanish from the record.
  world.isOffline = true
  await clock.advance(61_000)
  await $.turn.complete(TURN)
  await clock.settle()
  expect(asked('gh')).toBe(3)
  expect(pulse().auto.pr.number).toBe(12)

  world.isOffline = false
  world.pr = '<html>502</html>'
  await clock.advance(61_000)
  await $.turn.complete(TURN)
  await clock.settle()
  expect(asked('gh')).toBe(4)
  expect(pulse().auto.pr.number).toBe(12)
})

test('a subagent turn writes nothing, and how the main turn ended is kept', async ($, on) => {
  const { clock, pulse, writes } = host(on, REPO)

  await $.turn.complete({ ...TURN, agentId: 'a1' })
  expect(writes.size).toBe(0)

  await $.turn.complete({ ...TURN, reason: 'error' })
  expect(pulse().auto.turn).toBe('error')
  await $.turn.complete({ ...TURN, reason: 'aborted', isAborted: true })
  expect(pulse().auto.turn).toBe('aborted')

  // A start that is not the chat's first (this mod reloading, say) is no
  // turn: how and when the last one ended stays.
  await clock.advance(10_000)
  await $.session.start(START)
  expect(pulse().auto).toMatchObject({ turn: 'aborted', lastTurnAt: '2026-01-01T12:00:00.000Z' })
  expect(pulse().updatedAt).toBe('2026-01-01T12:00:10.000Z')
})

test('a start with a record on disk keeps how its last turn ended', async ($, on) => {
  const auto = { turn: 'error', agentsOut: 0, lastTurnAt: '2026-01-01T09:00:00.000Z' }
  const { pulse } = host(on, { ...REPO, record: JSON.stringify({ v: 1, sessionId: SESSION, auto }) })

  // A resumed chat, or this mod reloading: no turn ended, so the old end stands.
  await $.session.start(START)
  expect(pulse().auto).toMatchObject({ turn: 'error', lastTurnAt: '2026-01-01T09:00:00.000Z', branch: 'feat/search' })
  expect(pulse().updatedAt).toBe('2026-01-01T12:00:00.000Z')

  // Until one does.
  await $.turn.complete(TURN)
  expect(pulse().auto).toMatchObject({ turn: 'idle', lastTurnAt: '2026-01-01T12:00:00.000Z' })
})

test('another chat in the same process does not inherit how the last one ended', async ($, on) => {
  const { clock, pulse, world } = host(on, REPO)

  await $.turn.complete({ ...TURN, reason: 'aborted', isAborted: true })
  await clock.settle()
  expect(pulse().auto.turn).toBe('aborted')

  // A /clear starts a chat with a new id and no start of its own; a reload
  // of this mod then writes its record, with no turn ended yet.
  world.sessionId = 's-0002'
  await clock.advance(10_000)
  await $.session.start(START)
  expect(pulse('s-0002')).toMatchObject({
    sessionId: 's-0002',
    auto: { turn: 'idle', lastTurnAt: '2026-01-01T12:00:10.000Z' },
  })
  // The first chat's record is left as it was.
  expect(pulse().auto).toMatchObject({ turn: 'aborted', lastTurnAt: '2026-01-01T12:00:00.000Z' })
})

test('a part-written record on disk is no record: the chat is idle since it started', async ($, on) => {
  const { pulse } = host(on, { ...REPO, record: '{"v": 1, "auto": {"turn": "abor' })

  await $.session.start(START)
  expect(pulse().auto).toMatchObject({ turn: 'idle', lastTurnAt: '2026-01-01T12:00:00.000Z' })
})

test('a session start writes the record before any turn', async ($, on) => {
  const { pulse } = host(on, REPO)

  expect(await $.session.start(START)).toEqual({ cwd: CWD })
  expect(pulse()).toMatchObject({
    sessionId: SESSION,
    auto: { turn: 'idle', branch: 'feat/search', lastTurnAt: '2026-01-01T12:00:00.000Z' },
  })
  // Outside cmux there is no terminal to point back at.
  expect(pulse().auto.terminal).toBeUndefined()
})

test('outside git the record has no board, no git facts, and gh is not asked', async ($, on) => {
  const { asked, clock, pulse } = host(on, { board: JSON.stringify(BOARD), pr: JSON.stringify(PR) })

  await $.turn.complete(TURN)
  await clock.settle()
  expect(pulse()).toEqual({
    v: 1,
    sessionId: SESSION,
    // With no repository, the folder the session is in.
    product: 'lumen-wt',
    cwd: CWD,
    transcriptPath: TRANSCRIPT,
    updatedAt: '2026-01-01T12:00:00.000Z',
    auto: { turn: 'idle', agentsOut: 2, lastTurnAt: '2026-01-01T12:00:00.000Z' },
  })
  expect(asked('gh')).toBe(0)
})

test('a git too old to give absolute paths keeps the branch facts and leaves the board out', async ($, on) => {
  const { clock, pulse } = host(on, { ...REPO, isOldGit: true })

  await $.turn.complete(TURN)
  await clock.settle()
  expect(pulse().auto).toMatchObject({ branch: 'feat/search', dirty: 2, pr: { number: 12 } })
  expect('board' in pulse()).toBe(false)
  // Not `.git`, and not the flag: the folder the session is in.
  expect(pulse().product).toBe('lumen-wt')
})

test('a detached HEAD has no branch and no PR', async ($, on) => {
  const { asked, clock, pulse } = host(on, {
    ...REPO,
    status: '# branch.oid abc\n# branch.head (detached)\n',
  })

  await $.turn.complete(TURN)
  await clock.settle()
  expect(pulse().auto).toMatchObject({ dirty: 0, turn: 'idle' })
  expect('branch' in pulse().auto).toBe(false)
  expect('ahead' in pulse().auto).toBe(false)
  expect(asked('gh')).toBe(0)
})

test('a board file that is not a board is left out, and a loose one is held to the shape', async ($, on) => {
  const { pulse, world } = host(on, REPO)

  for (const board of ['{"title": "Search rew', '[]', 'null', '{"title": 3, "units": []}', '{"title": "x"}']) {
    world.board = board
    await $.turn.complete(TURN)
    expect('board' in pulse()).toBe(false)
    expect(pulse().auto.branch).toBe('feat/search')
  }

  world.board = JSON.stringify({
    v: 1,
    title: 'Search rework',
    // A row with a field missing is dropped, a field nobody promised too.
    units: [{ sym: '▶', name: 'Search', state: 'running', path: '/work/lumen/a.ts' }, { sym: '·' }, 'x'],
    needsYou: { question: 'Ship it?', answers: ['yes', 4, 'no'] },
    notes: 'not part of the board',
  })
  await $.turn.complete(TURN)
  expect(pulse().board).toEqual({
    title: 'Search rework',
    units: [{ sym: '▶', name: 'Search', state: 'running' }],
    steps: [],
    needsYou: { question: 'Ship it?', answers: ['yes', 'no'] },
  })
})

test('a hosted session writes nothing', async ($, on) => {
  const { asked, clock, writes } = host(on, { ...REPO, isHosted: true })

  await $.session.start(START)
  expect((await $.turn.complete(TURN)).text).toBe('done')
  await clock.settle()
  expect(writes.size).toBe(0)
  expect(asked('gh')).toBe(0)
})

test('a write that fails changes nothing about the turn or the start', async ($, on) => {
  const { clock, world, pulse, writes } = host(on, { ...REPO, isReadOnly: true })

  expect(await $.session.start(START)).toEqual({ cwd: CWD })
  expect((await $.turn.complete(TURN)).text).toBe('done')
  await clock.settle()
  expect(writes.size).toBe(0)

  // And the next one that can be written is.
  world.isReadOnly = false
  expect((await $.turn.complete(TURN)).text).toBe('done')
  expect(pulse().auto.turn).toBe('idle')
})
