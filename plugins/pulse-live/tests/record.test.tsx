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
  isHosted?: boolean
  /** True for a disk that refuses the record. */
  isReadOnly?: boolean
}

/**
 * Stands in for the engine and the machine: git, gh, the disk, the clock, the
 * env. The world is read at each call, so a test changes it as it goes.
 */
const host = (on: On, world: World = {}) => {
  const writes = new Map<string, string>()
  const asked: string[][] = []
  const clock = mock.clock(on, { now: NOON })
  mock.env(on, { HOME, ...world.env })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('session.id', () => ({ value: SESSION }))
  on('session.cwd', () => ({ value: CWD }))
  on('session.info', () => ({
    value: { transcriptPath: TRANSCRIPT, isHosted: world.isHosted ?? false },
  }))
  on('agent.list', () => ({
    value: [{ status: 'running' }, { status: 'waiting' }, { status: 'idle' }, { status: 'completed' }] as never,
  }))
  on('fs.read', (_, e) =>
    e.path === `${GIT_DIR}/pulse.json` && world.board !== undefined
      ? { value: world.board }
      : { deny: 'ENOENT' },
  )
  on('fs.write', (_, e) => {
    if (world.isReadOnly === true) return { deny: 'EROFS' }
    writes.set(e.path, e.text)

    return { value: undefined }
  })
  on('process.run', (_, e) => {
    asked.push([...e.argv])
    const said = (stdout: string | undefined) => ({
      value: {
        exitCode: stdout === undefined ? 1 : 0,
        stdout: stdout ?? '',
        stderr: '',
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    })
    const [program, ...args] = e.argv
    if (e.init?.cwd !== CWD) return said(undefined)
    if (program === 'gh') return said(world.pr)
    if (world.status === undefined) return said(undefined)
    if (args.includes('rev-parse')) return said(`${GIT_DIR}\n/work/lumen/.git\n`)

    return said(args.includes('status') ? world.status : undefined)
  })

  return {
    world,
    clock,
    asked: (program: string) => asked.filter(argv => argv[0] === program).length,
    /** The record as last written, or undefined when nothing wrote it. */
    pulse: () => {
      const text = writes.get(FILE)

      return text === undefined ? undefined : JSON.parse(text)
    },
    writes,
  }
}

const REPO = { status: STATUS, pr: JSON.stringify(PR), board: JSON.stringify(BOARD) }

test('a turn end writes the board and the free facts to one file per chat', async ($, on) => {
  const { pulse, writes } = host(on, {
    ...REPO,
    env: { CMUX_WORKSPACE_ID: 'ws-1', CMUX_SURFACE_ID: 'sf-1' },
  })

  // The turn's own result passes through untouched.
  expect((await $.turn.complete(TURN)).text).toBe('done')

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

test('a session start writes the record before any turn', async ($, on) => {
  const { pulse } = host(on, REPO)

  expect(await $.session.start(START)).toEqual({ cwd: CWD })
  expect(pulse()).toMatchObject({ sessionId: SESSION, auto: { turn: 'idle', branch: 'feat/search' } })
  // Outside cmux there is no terminal to point back at.
  expect(pulse().auto.terminal).toBeUndefined()
})

test('gh is asked at most once a minute however fast the turns come', async ($, on) => {
  const { asked, clock, pulse } = host(on, REPO)

  await $.session.start(START)
  await $.turn.complete(TURN)
  await clock.advance(30_000)
  await $.turn.complete(TURN)
  expect(asked('gh')).toBe(1)
  // The answer held is still in the record, and git is read every time.
  expect(pulse().auto.pr.checks).toBe('2/4')
  expect(pulse().updatedAt).toBe('2026-01-01T12:00:30.000Z')
  expect(asked('git')).toBe(6)

  await clock.advance(31_000)
  await $.turn.complete(TURN)
  expect(asked('gh')).toBe(2)
})

test('a branch with no PR is asked about once a minute too, and has no pr', async ($, on) => {
  const { asked, pulse } = host(on, { status: STATUS })

  await $.turn.complete(TURN)
  await $.turn.complete(TURN)
  expect(asked('gh')).toBe(1)
  expect(pulse().auto.branch).toBe('feat/search')
  expect('pr' in pulse().auto).toBe(false)
  expect('board' in pulse()).toBe(false)
})

test('a subagent turn writes nothing, and how the main turn ended is kept', async ($, on) => {
  const { pulse, writes } = host(on, REPO)

  await $.turn.complete({ ...TURN, agentId: 'a1' })
  expect(writes.size).toBe(0)

  await $.turn.complete({ ...TURN, reason: 'aborted', isAborted: true })
  expect(pulse().auto.turn).toBe('aborted')
  await $.turn.complete({ ...TURN, reason: 'error' })
  expect(pulse().auto.turn).toBe('error')
})

test('outside git the record has no board, no git facts, and gh is not asked', async ($, on) => {
  const { asked, pulse } = host(on, { board: JSON.stringify(BOARD), pr: JSON.stringify(PR) })

  await $.turn.complete(TURN)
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

test('a detached HEAD has no branch and no PR', async ($, on) => {
  const { asked, pulse } = host(on, {
    ...REPO,
    status: '# branch.oid abc\n# branch.head (detached)\n',
  })

  await $.turn.complete(TURN)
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
  const { writes } = host(on, { ...REPO, isHosted: true })

  await $.session.start(START)
  expect((await $.turn.complete(TURN)).text).toBe('done')
  expect(writes.size).toBe(0)
})

test('a write that fails changes nothing about the turn or the start', async ($, on) => {
  const { writes } = host(on, { ...REPO, isReadOnly: true })

  expect(await $.session.start(START)).toEqual({ cwd: CWD })
  expect((await $.turn.complete(TURN)).text).toBe('done')
  expect(writes.size).toBe(0)
})
