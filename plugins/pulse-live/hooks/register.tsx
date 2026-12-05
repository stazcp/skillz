import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Auto, Board, Pr, PrCache, PulseRecord, Step, Unit } from '../types'
import { fit, paneOf, rowOf } from './lines'
import type { Line, Span } from './lines'

// How long a `gh` answer stands, so a fast loop of turns asks once a minute.
const GH_TTL_MS = 60_000
// The most `gh` answers kept, so a session of any length stays small.
const CACHED = 50
// Git is local and is waited for, so it gets little time; `gh` goes to the
// network, and nothing waits for it.
const GIT_MS = 3_000
const GH_MS = 10_000
const TURNS = new Set(['idle', 'aborted', 'error', 'refusal'])
// What `gh pr view` says on stderr when the branch has no PR.
const NO_PR = /no pull requests found/i
// Checks that did not run are not counted, so `3/3` can mean all green.
const UNCOUNTED = new Set(['SKIPPED', 'NEUTRAL'])
// An agent in one of these is still out; `idle` and the ended ones are not.
const OUT = new Set(['pending', 'running', 'waiting'])
// `/pulse-live` and the pane it shows and hides, which holds the whole board.
const COMMAND = 'pulse-live'
const PANE = 'pulse-live'
const TITLE = 'Pulse'
// The fewest cells a drawing is sized to, whatever the surface says it has.
const NARROW = 20
const NO_RECORD =
  'No pulse record for this chat. One is written at each turn end, though never in a hosted session.'

const prCache = atom({ plugin: 'pulse-live', key: 'prCache' } as const, {} as PrCache, {
  shape: 'pr-cache-1',
})
// This chat's record as last written: what the row and the pane draw. None
// until the first write, and none where nothing is written (a hosted session).
const kept = atom({ plugin: 'pulse-live', key: 'record' } as const, null as PulseRecord | null, {
  shape: 'record-1',
})

/** A command's stdout, or undefined when it failed, timed out or is not there. */
const run = async (
  $: EngineInterface,
  argv: readonly string[],
  init: { cwd: string; timeoutMs: number; env?: Record<string, string> },
) => {
  const ran = await $.process.run(argv, init).catch(() => undefined)

  return ran?.exitCode === 0 ? ran.stdout : undefined
}

/** Branch, changed files and commits ahead, from one `git status --porcelain=v2 --branch`. */
const gitOf = (porcelain: string) => {
  const head = /^# branch\.head (.+)$/m.exec(porcelain)?.[1]
  const ahead = /^# branch\.ab \+(\d+) -\d+$/m.exec(porcelain)?.[1]

  return {
    // A detached HEAD has no branch, and a branch with no upstream no count ahead.
    ...(head === undefined || head === '(detached)' ? {} : { branch: head }),
    dirty: porcelain.split('\n').filter(line => line !== '' && !line.startsWith('#')).length,
    ...(ahead === undefined ? {} : { ahead: Number(ahead) }),
  }
}

/** `gh pr view --json` to `{ number, url, state, checks: "passed/total" }`. */
const prOf = (json: string): Pr | null => {
  try {
    const pr = JSON.parse(json) as Record<string, unknown>
    const { number, url, state, statusCheckRollup } = pr
    if (typeof number !== 'number' || typeof url !== 'string' || typeof state !== 'string') {
      return null
    }
    // A check run says how it ended in `conclusion`, a commit status in `state`.
    const checks = (Array.isArray(statusCheckRollup) ? statusCheckRollup : [])
      .map(one => {
        const { conclusion, state: status } = (one ?? {}) as Record<string, unknown>

        return typeof conclusion === 'string' && conclusion !== '' ? conclusion : status
      })
      .filter(ended => typeof ended !== 'string' || !UNCOUNTED.has(ended))
    const passed = checks.filter(ended => ended === 'SUCCESS').length

    return { number, url, state: state.toLowerCase(), checks: `${passed}/${checks.length}` }
  } catch {
    return null
  }
}

const keyOf = (cwd: string, branch: string) => `${cwd}\n${branch}`

/**
 * Asks `gh` for the branch's PR when the answer held is over a minute old,
 * and says whether it brought a new one. The ask is stamped before it is
 * made, so however fast the turns come it is made once a minute, and one
 * that fails (no network, a timeout) leaves the last answer standing.
 */
const refresh = async ($: EngineInterface, cwd: string, branch: string) => {
  const key = keyOf(cwd, branch)
  const now = await $.clock.now()
  const held = (await read($, prCache))[key]
  if (held !== undefined && now - held.at < GH_TTL_MS) return false

  const keep = (pr: Pr | null) =>
    update($, prCache, cache => {
      const { [key]: _, ...rest } = cache

      return Object.fromEntries(Object.entries({ ...rest, [key]: { at: now, pr } }).slice(-CACHED))
    })
  await keep(held?.pr ?? null)
  const ran = await $.process
    // The branch by name: by the time `gh` runs, another may be checked out.
    .run(['gh', 'pr', 'view', branch, '--json', 'number,url,state,statusCheckRollup'], {
      cwd,
      timeoutMs: GH_MS,
      // Never a question or an update notice: nobody is there to read one.
      env: { GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1' },
    })
    .catch(() => undefined)
  // Only `gh` saying the branch has none clears a PR. Anything else that is
  // not a PR (no `gh`, not signed in, no network, an answer that does not
  // read) is no answer, and the last one stands.
  const isNone = ran !== undefined && ran.exitCode !== 0 && NO_PR.test(ran.stderr)
  const pr = ran?.exitCode === 0 ? prOf(ran.stdout) : null
  if (pr === null && !isNone) return false
  await keep(pr)

  return true
}

const rows = (value: unknown) =>
  (Array.isArray(value) ? value : []).filter(
    (row): row is Record<string, unknown> => typeof row === 'object' && row !== null,
  )

const isText = (value: unknown): value is string => typeof value === 'string'

/**
 * The board as the skill wrote it, held to the record's shape: only the
 * fields a reader is promised, a malformed row dropped, and nothing at all
 * when it is not a board.
 */
const boardOf = (json: string): Board | undefined => {
  try {
    const raw = JSON.parse(json) as Record<string, unknown> | null
    if (typeof raw !== 'object' || raw === null) return undefined
    const { title, units, steps, needsYou, writtenAt } = raw
    if (!isText(title) || !Array.isArray(units)) return undefined
    const asked = (needsYou ?? {}) as Record<string, unknown>

    return {
      title,
      units: rows(units).flatMap(({ sym, ref, url, name, state }): Unit[] =>
        isText(sym) && isText(name) && isText(state)
          ? [{ sym, ...(isText(ref) ? { ref } : {}), ...(isText(url) ? { url } : {}), name, state }]
          : [],
      ),
      steps: rows(steps).flatMap(({ name, sym, fact }): Step[] =>
        isText(name) && isText(sym) && isText(fact) ? [{ name, sym, fact }] : [],
      ),
      ...(isText(asked.question)
        ? {
            needsYou: {
              question: asked.question,
              answers: (Array.isArray(asked.answers) ? asked.answers : []).filter(isText),
            },
          }
        : {}),
      ...(isText(writtenAt) ? { writtenAt } : {}),
    }
  } catch {
    return undefined
  }
}

const basename = (path: string) => path.replace(/\/+$/, '').split('/').at(-1) ?? path

// How this chat's last turn ended and when, for a rewrite that comes after it.
let last: (Pick<Auto, 'turn' | 'lastTurnAt'> & { sessionId: string }) | undefined
// One write at a time, so two never cross in the file.
let writing: Promise<unknown> = Promise.resolve()
// The chat a /clear or a resume just ended. A write of its record still on
// its way (one waiting on `gh`, say) may land in its file, and is no longer
// this process's to draw.
let ended: string | undefined

/**
 * Writes this chat's record, and answers with the chat, folder and branch it
 * is on. Every read that fails leaves its field out. `turn` is how a turn
 * just ended; with none (a start, a rewrite) the record keeps what it said.
 * `only` names the chat a rewrite is for: by the time it runs, a /clear or a
 * resume may have put another in its place, and then nothing is written.
 */
const write = async ($: EngineInterface, turn?: Auto['turn'], only?: string) => {
  const [sessionId, cwd, info, home, agents, at] = await Promise.all([
    $.session.id(),
    $.session.cwd(),
    $.session.info(),
    $.env.get('HOME'),
    $.agent.list().catch(() => []),
    $.clock.now(),
  ])
  // A hosted session's disk is not the person's, and no home is nowhere to write.
  if (home === undefined || home === '' || info.isHosted === true) return undefined
  if (only !== undefined && sessionId !== only) return undefined

  const file = `${home}/.claude/pulse/sessions/${sessionId}.json`
  const now = new Date(at).toISOString()
  if (turn !== undefined) last = { sessionId, turn, lastTurnAt: now }
  // Another chat in this process (a /clear, a resume) is not this one.
  if (last?.sessionId !== sessionId) last = undefined
  // A start after a reload or a resume: the record on disk knows the last turn.
  last ??= await $.fs
    .read(file)
    .then(text => {
      const { auto } = JSON.parse(text) as Partial<PulseRecord>

      return auto !== undefined && TURNS.has(auto.turn) && typeof auto.lastTurnAt === 'string'
        ? { sessionId, turn: auto.turn, lastTurnAt: auto.lastTurnAt }
        : undefined
    })
    .catch(() => undefined)
  // A chat with no turn yet is idle since it started.
  last ??= { sessionId, turn: 'idle', lastTurnAt: now }

  // Two lines: this worktree's git directory, where the skill keeps the
  // board, and the one all worktrees share, whose folder names the product.
  const dirs = await run(
    $,
    ['git', 'rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir'],
    { cwd, timeoutMs: GIT_MS },
  )
  // A git too old for `--path-format` (before 2.31) prints the flag back and
  // relative paths: only an absolute path is taken, so the record then has
  // the branch facts, no board, and the session's folder for its product.
  const [gitDir, common] = (dirs === undefined ? [] : dirs.split('\n')).map(dir =>
    dir.startsWith('/') ? dir : undefined,
  )
  const isRepo = dirs !== undefined
  const status = isRepo
    ? await run($, ['git', '--no-optional-locks', 'status', '--porcelain=v2', '--branch'], {
        cwd,
        timeoutMs: GIT_MS,
      })
    : undefined
  const git = status === undefined ? undefined : gitOf(status)
  // Only what `gh` last said: asking it is `refresh`'s, and is never waited for.
  const pr =
    git?.branch === undefined
      ? undefined
      : ((await read($, prCache))[keyOf(cwd, git.branch)]?.pr ?? undefined)
  const board =
    gitDir === undefined
      ? undefined
      : await $.fs.read(`${gitDir}/pulse.json`).then(boardOf, () => undefined)
  const [workspace, surface, socket] = await Promise.all([
    $.env.get('CMUX_WORKSPACE_ID'),
    $.env.get('CMUX_SURFACE_ID'),
    $.env.get('CMUX_SOCKET_PATH'),
  ])
  // A bare repository has no folder above its git directory: it is the name.
  const root = common === undefined ? cwd : common.replace(/\/\.git\/?$/, '')

  const pulse: PulseRecord = {
    v: 1,
    sessionId,
    product: basename(root),
    cwd,
    transcriptPath: info.transcriptPath,
    updatedAt: now,
    auto: {
      ...git,
      ...(pr === undefined ? {} : { pr }),
      turn: last.turn,
      agentsOut: agents.filter(one => OUT.has(one.status)).length,
      lastTurnAt: last.lastTurnAt,
      ...(surface === undefined
        ? {}
        : {
            terminal: {
              ...(workspace === undefined ? {} : { workspace }),
              surface,
              ...(socket === undefined ? {} : { socket }),
            },
          }),
    },
    ...(board === undefined ? {} : { board }),
  }

  // Kept for the row and the pane first, which draw it whether or not the
  // disk takes the file.
  if (sessionId !== ended) await update($, kept, () => pulse).catch(() => undefined)
  // One plain write: this API has no rename to make it one step, so a reader
  // can meet the file part written and must keep its last good copy.
  await $.fs.write(file, `${JSON.stringify(pulse, null, 2)}\n`)

  return { sessionId, cwd, branch: git?.branch }
}

const queued = ($: EngineInterface, turn?: Auto['turn'], only?: string) => {
  const next = writing.then(() => write($, turn, only))
  writing = next.catch(() => undefined)

  return next
}

/**
 * Writes the record from what is at hand, which is all the event waits for,
 * then lets `gh` be asked behind it: a new answer writes the record again,
 * for the chat that asked and no other.
 */
const record = async ($: EngineInterface, turn?: Auto['turn']) => {
  const on = await queued($, turn)
  if (on?.branch === undefined) return
  const { sessionId, cwd, branch } = on
  void refresh($, cwd, branch)
    .then(isNew => (isNew ? queued($, undefined, sessionId) : undefined))
    .catch(() => undefined)
}

/** A span's style as a Text takes it, with nothing left `undefined`. */
const styleOf = ({ color, isDim, isBold }: Span) => ({
  ...(color === undefined ? {} : { color }),
  ...(isDim === true ? { dimColor: true } : {}),
  ...(isBold === true ? { weight: 'bold' as const } : {}),
})

// This mod only watches: every hook passes the event on unchanged, and one
// that fails is skipped, so the session behaves the same with or without it.
export const register: Register = on => {
  // The process starting, or this mod loading: a chat opened here has its
  // record before its first turn. One begun by /clear gets it at its first
  // turn end.
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    // The command first, so a record that cannot be written costs no command.
    await $.command
      .register({ name: COMMAND, description: 'Show or hide the whole pulse board in a pane' })
      .catch(() => undefined)
    await record($)

    return started
  }).catch(($, e, next) => next(e))

  // A /clear or a resume puts another chat in this process, with no start of
  // its own: the row goes, and comes back with that chat's first record.
  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear' || e.reason === 'resume') {
      ended = e.sessionId
      await update($, kept, () => null)
    }

    return next(e)
  }).catch(($, e, next) => next(e))

  // `/pulse-live` shows the whole board in a pane, and hides it again. The
  // engine's own list says whether it is on screen, so a pane the person
  // closed by its mark is shown again, not "hidden" a second time. One that
  // is open and unseen (behind another pane's tab, or drawn by no surface
  // yet) is closed and opened anew, which is what brings a pane to the
  // front: opening an open one leaves it where it is.
  on('command.run', { command: COMMAND }, async $ => {
    const up = (await $.ui.panes()).find(pane => pane.id === PANE)
    if (up !== undefined) {
      await $.ui.close({ id: PANE })
      if (up.isShown && up.isPlaced) return { text: 'Pulse board hidden.' }
    }
    const opened = await $.ui.open({ id: PANE, title: TITLE })

    return {
      text: opened.isPlaced
        ? 'Pulse board shown. /pulse-live hides it.'
        : `Pulse board opened, but nothing draws it here yet: ${opened.reason}`,
    }
  }).catch(() => ({ text: 'Pulse board: the pane could not be shown or hidden.' }))

  // The main conversation's turn end, never a subagent's.
  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    if (e.agentId !== undefined) return done
    await record($, e.reason === 'answer' ? 'idle' : e.reason)

    return done
  }).catch(($, e, next) => next(e))

  // One row above the prompt, from the record as last written:
  //   ◆ lumen  Search rework  ✔3 ▶1 ✖1  needs you: Fix locale here or later?
  // or, with no board, what code read for free. The band asks each plugin
  // for its own row, so another's (orc-ledger's, say) stands beside this one.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const held = await read($, kept)
    if (e.props.hasSurvey || held === null) return next(e)

    const { Box, Text } = $.ui.resolve(e)
    const row = fit(rowOf(held, e.props.isWorking), Math.max(NARROW, e.props.bodyColumns))

    return (
      <Box>
        <Text wrap="truncate-end">
          {row.map(span => (
            <Text {...styleOf(span)}>{span.text}</Text>
          ))}
        </Text>
      </Box>
    )
  })

  // The pane `/pulse-live` opens: the whole board, sized to where the surface
  // seated it. As a widget (a minimized pane on the desktop app) it is the
  // row, which reads at a glance.
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Link } = $.ui.resolve(e)
    const held = await read($, kept)
    const width = Math.max(NARROW, e.props.bodyColumns)
    const lines: Line[] =
      held === null
        ? [{ spans: [{ text: NO_RECORD, isDim: true }], isWrapped: true }]
        : e.props.placement === 'widget'
          ? [{ spans: rowOf(held, undefined) }]
          : paneOf(held, width)

    // On one monospaced face everywhere, so the tables' columns line up off
    // the terminal too. Each line is one Text, so a long one wraps as prose
    // does and a table's is cut at the edge, links and all.
    return (
      <Box flexDirection="column" mono>
        {lines.map(({ spans, isWrapped }) => (
          <Box>
            <Text wrap={isWrapped === true ? 'wrap' : 'truncate-end'}>
              {spans.length === 0 && ' '}
              {(isWrapped === true ? spans : fit(spans, width)).map(span =>
                span.href === undefined ? (
                  <Text {...styleOf(span)}>{span.text}</Text>
                ) : (
                  <Link href={span.href} label={span.text} />
                ),
              )}
            </Text>
          </Box>
        ))}
      </Box>
    )
  })
}
