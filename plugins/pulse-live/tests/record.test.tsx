import { expect, test } from 'claude-code/testing'

import { BOARD, CWD, FILE, PR, REPO, SESSION, START, STATUS, TRANSCRIPT, TURN, host } from './host'

test('a turn end writes the board and the free facts to one file per chat', async ($, on) => {
  const { clock, pulse, writes } = host($, on, {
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
    // No pane is up, so pulse prints its board in the chat.
    pane: 'closed',
    board: BOARD,
  })
  expect([...writes.keys()]).toEqual([FILE])
  expect(writes.get(FILE)?.endsWith('}\n')).toBe(true)
})

test('nothing waits for gh: the record is there first, and the PR joins it', async ($, on) => {
  const { clock, pulse } = host($, on, { ...REPO, ghMs: 5_000 })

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
  const { asked, clock, pulse } = host($, on, REPO)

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
  const { asked, clock, pulse, world } = host($, on, { status: STATUS })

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
  const { clock, pulse, writes } = host($, on, REPO)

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
  const { pulse } = host($, on, { ...REPO, record: JSON.stringify({ v: 1, sessionId: SESSION, auto }) })

  // A resumed chat, or this mod reloading: no turn ended, so the old end stands.
  await $.session.start(START)
  expect(pulse().auto).toMatchObject({ turn: 'error', lastTurnAt: '2026-01-01T09:00:00.000Z', branch: 'feat/search' })
  expect(pulse().updatedAt).toBe('2026-01-01T12:00:00.000Z')

  // Until one does.
  await $.turn.complete(TURN)
  expect(pulse().auto).toMatchObject({ turn: 'idle', lastTurnAt: '2026-01-01T12:00:00.000Z' })
})

test('another chat in the same process does not inherit how the last one ended', async ($, on) => {
  const { clock, pulse, world } = host($, on, REPO)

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
  const { pulse } = host($, on, { ...REPO, record: '{"v": 1, "auto": {"turn": "abor' })

  await $.session.start(START)
  expect(pulse().auto).toMatchObject({ turn: 'idle', lastTurnAt: '2026-01-01T12:00:00.000Z' })
})

test('a session start writes the record before any turn', async ($, on) => {
  const { pulse } = host($, on, REPO)

  expect(await $.session.start(START)).toEqual({ cwd: CWD })
  expect(pulse()).toMatchObject({
    sessionId: SESSION,
    auto: { turn: 'idle', branch: 'feat/search', lastTurnAt: '2026-01-01T12:00:00.000Z' },
  })
  // Outside cmux there is no terminal to point back at.
  expect(pulse().auto.terminal).toBeUndefined()
})

test('outside git the record has no board, no git facts, and gh is not asked', async ($, on) => {
  const { asked, clock, pulse } = host($, on, { board: JSON.stringify(BOARD), pr: JSON.stringify(PR) })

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
    pane: 'closed',
  })
  expect(asked('gh')).toBe(0)
})

test("outside git the board is the one pulse keeps for this chat under the home folder", async ($, on) => {
  const { asked, clock, pulse, world } = host($, on, { loose: JSON.stringify(BOARD), byMain: true })

  await $.turn.complete(TURN)
  await clock.settle()
  expect(pulse().board).toEqual(BOARD)
  expect(pulse().auto).toEqual({ turn: 'idle', agentsOut: 2, lastTurnAt: '2026-01-01T12:00:00.000Z' })
  expect(asked('gh')).toBe(0)

  // The file says it is another chat's, or says no chat: its board, and the
  // question on it, are not this chat's.
  for (const sessionId of ['s-0009', '', undefined]) {
    world.loose = JSON.stringify({ ...BOARD, sessionId })
    await $.turn.complete(TURN)
    expect('board' in pulse()).toBe(false)
  }

  // Another chat reads its own file, not this one's.
  world.loose = JSON.stringify({ ...BOARD, sessionId: 's-0002' })
  world.sessionId = 's-0002'
  await $.session.start(START)
  expect(pulse('s-0002').board).toEqual({ ...BOARD, sessionId: 's-0002' })

  // A file that is not a board is no board.
  world.loose = 'not json'
  await $.turn.complete(TURN)
  expect('board' in pulse('s-0002')).toBe(false)
})

test('inside a repository the board is the git directory\'s, never the one under the home folder', async ($, on) => {
  const { pulse, world } = host($, on, { ...REPO, board: undefined, loose: JSON.stringify(BOARD) })

  await $.turn.complete(TURN)
  expect('board' in pulse()).toBe(false)

  // A git too old to say where its directory is has no board either.
  world.isOldGit = true
  await $.turn.complete(TURN)
  expect('board' in pulse()).toBe(false)
})

test('a git too old to give absolute paths keeps the branch facts and leaves the board out', async ($, on) => {
  const { clock, pulse } = host($, on, { ...REPO, isOldGit: true })

  await $.turn.complete(TURN)
  await clock.settle()
  expect(pulse().auto).toMatchObject({ branch: 'feat/search', dirty: 2, pr: { number: 12 } })
  expect('board' in pulse()).toBe(false)
  // Not `.git`, and not the flag: the folder the session is in.
  expect(pulse().product).toBe('lumen-wt')
})

test('a detached HEAD has no branch and no PR', async ($, on) => {
  const { asked, clock, pulse } = host($, on, {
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
  const { pulse, world } = host($, on, REPO)

  for (const board of ['{"title": "Search rew', '[]', 'null', '{"title": 3, "units": []}', '{"title": "x"}']) {
    world.board = board
    await $.turn.complete(TURN)
    expect('board' in pulse()).toBe(false)
    expect(pulse().auto.branch).toBe('feat/search')
  }

  const loose = {
    v: 1,
    sessionId: SESSION,
    title: 'Search rework',
    // A row with a field missing is dropped, a field nobody promised too.
    units: [{ sym: '▶', name: 'Search', state: 'running', path: '/work/lumen/a.ts' }, { sym: '·' }, 'x'],
    needsYou: { question: 'Ship it?', answers: ['yes', 'no'] },
    notes: 'not part of the board',
  }
  world.board = JSON.stringify(loose)
  await $.turn.complete(TURN)
  expect(pulse().board).toEqual({
    title: 'Search rework',
    units: [{ sym: '▶', name: 'Search', state: 'running' }],
    steps: [],
    needsYou: { question: 'Ship it?', answers: ['yes', 'no'] },
    sessionId: SESSION,
  })

  // An answer may be sent as the person's prompt, so a list that is anything
  // but strings is no list: the question stands, with nothing to pick from.
  for (const answers of [['yes', 4, 'no'], 'yes', { 0: 'yes' }, null]) {
    world.board = JSON.stringify({ ...loose, needsYou: { question: 'Ship it?', answers } })
    await $.turn.complete(TURN)
    expect(pulse().board.needsYou).toEqual({ question: 'Ship it?', answers: [] })
  }
})

test("a record carries its own chat's board, never another's", async ($, on) => {
  const { pulse, world } = host($, on, REPO)

  // The worktree's board was written by another chat, or by a pulse from
  // before boards said who wrote them: its question is not this chat's.
  for (const sessionId of ['s-0009', '', undefined, 7]) {
    world.board = JSON.stringify({ ...BOARD, sessionId })
    await $.turn.complete(TURN)
    expect('board' in pulse()).toBe(false)
    expect(pulse().auto.branch).toBe('feat/search')
  }

  // This chat writes its own, and the record has it.
  world.board = JSON.stringify(BOARD)
  await $.turn.complete(TURN)
  expect(pulse().board).toEqual(BOARD)

  // Another chat in the same worktree starts with no board.
  world.sessionId = 's-0002'
  await $.session.start(START)
  expect('board' in pulse('s-0002')).toBe(false)
  expect(pulse().board).toEqual(BOARD)
})

test('a running turn is in the record from its start to its end', async ($, on) => {
  const { clock, pulse } = host($, on, REPO)
  await $.session.start(START)
  expect(pulse().auto.turn).toBe('idle')
  expect('turnStartedAt' in pulse().auto).toBe(false)

  // The turn's own start passes through untouched, and the record says so.
  await clock.advance(10_000)
  expect(await $.turn.start({ text: 'go', turnId: 't1' })).toEqual({ turnId: 't1' })
  expect(pulse().auto).toMatchObject({
    turn: 'working',
    turnStartedAt: '2026-01-01T12:00:10.000Z',
    // When the last turn ended is not moved by a new one starting.
    lastTurnAt: '2026-01-01T12:00:00.000Z',
  })

  // A subagent's turn is not the chat's, starting or ending.
  await clock.advance(5_000)
  await $.turn.start({ text: 'look', turnId: 't2', agentId: 'a1' })
  await $.turn.complete({ ...TURN, turnId: 't2', agentId: 'a1' })
  expect(pulse().auto).toMatchObject({ turn: 'working', turnStartedAt: '2026-01-01T12:00:10.000Z' })

  // A rewrite while it runs (gh answering, another start) keeps it running.
  await $.session.start(START)
  expect(pulse().auto.turn).toBe('working')

  await clock.advance(5_000)
  await $.turn.complete({ ...TURN, reason: 'error' })
  expect(pulse().auto).toMatchObject({ turn: 'error', lastTurnAt: '2026-01-01T12:00:20.000Z' })
  expect('turnStartedAt' in pulse().auto).toBe(false)
})

test('a record left saying working is not believed at the next start', async ($, on) => {
  const auto = { turn: 'working', turnStartedAt: '2026-01-01T09:00:00.000Z', agentsOut: 0, lastTurnAt: '2026-01-01T08:00:00.000Z' }
  const { pulse } = host($, on, { ...REPO, record: JSON.stringify({ v: 1, sessionId: SESSION, auto }) })

  // The process that was running that turn is gone: this one has none running.
  await $.session.start(START)
  expect(pulse().auto.turn).toBe('idle')
  expect('turnStartedAt' in pulse().auto).toBe(false)
})

test('a chat that ends says so in its record, and points at no terminal', async ($, on) => {
  const { clock, pulse, writes } = host($, on, {
    ...REPO,
    ghMs: 5_000,
    env: { CMUX_WORKSPACE_ID: 'ws-1', CMUX_SURFACE_ID: 'sf-1' },
  })
  const end = { sessionId: SESSION, resume: {} as never }

  await $.turn.complete(TURN)
  await clock.advance(5_000)
  expect(pulse().auto.terminal).toEqual({ workspace: 'ws-1', surface: 'sf-1' })

  // The person leaves mid-turn, with `gh`, asked as the turn started, still
  // out: the end passes through, and the record is closed with the rest of
  // it as it stood.
  await clock.advance(61_000)
  await $.turn.start({ text: 'go', turnId: 't2' })
  await clock.advance(1_000)
  expect(await $.session.end({ ...end, reason: 'prompt_input_exit' })).toEqual({ sessionId: SESSION })
  expect(pulse().auto).toEqual({
    branch: 'feat/search',
    dirty: 2,
    ahead: 2,
    pr: { number: 12, url: PR.url, state: 'open', checks: '2/4' },
    // A turn the end cut off did not answer.
    turn: 'aborted',
    agentsOut: 2,
    lastTurnAt: '2026-01-01T12:00:00.000Z',
    endedAt: '2026-01-01T12:01:07.000Z',
  })
  expect(pulse().updatedAt).toBe('2026-01-01T12:01:07.000Z')
  expect(pulse().board).toEqual(BOARD)

  // Nothing still on its way opens the record again: `gh` answers after the
  // chat has gone, and the record stays as it ended.
  const closed = pulse()
  await clock.advance(120_000)
  expect(pulse()).toEqual(closed)

  // Picked up again, it is a live chat with a terminal once more.
  await $.session.start(START)
  expect('endedAt' in pulse().auto).toBe(false)
  expect(pulse().auto.terminal).toEqual({ workspace: 'ws-1', surface: 'sf-1' })

  // This mod alone being turned off is not the chat ending: it goes on.
  const before = pulse()
  expect(await $.session.end({ ...end, reason: 'unload' as never })).toEqual({ sessionId: SESSION })
  expect(pulse()).toEqual(before)

  // A chat with no record (a hosted one, a disk that refused it) ends quietly.
  writes.clear()
  expect(await $.session.end({ ...end, reason: 'other' })).toEqual({ sessionId: SESSION })
  expect(writes.size).toBe(0)
})

test('a hosted session writes nothing', async ($, on) => {
  const { asked, clock, writes } = host($, on, { ...REPO, isHosted: true })

  await $.session.start(START)
  expect((await $.turn.complete(TURN)).text).toBe('done')
  await clock.settle()
  expect(writes.size).toBe(0)
  expect(asked('gh')).toBe(0)
})

test('a write that fails changes nothing about the turn or the start', async ($, on) => {
  const { clock, world, pulse, writes } = host($, on, { ...REPO, isReadOnly: true })

  expect(await $.session.start(START)).toEqual({ cwd: CWD })
  expect((await $.turn.complete(TURN)).text).toBe('done')
  await clock.settle()
  expect(writes.size).toBe(0)

  // And the next one that can be written is.
  world.isReadOnly = false
  expect((await $.turn.complete(TURN)).text).toBe('done')
  expect(pulse().auto.turn).toBe('idle')
})
