import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Auto, Board, Pr, PrCache, PulseRecord, Step, Unit } from '../types'

// How long a `gh` answer stands, so a fast loop of turns asks once a minute.
const GH_TTL_MS = 60_000
// The most `gh` answers kept, so a session of any length stays small.
const CACHED = 50
// How long git or `gh` may take before the turn end stops waiting for it.
const RUN_MS = 10_000
// Checks that did not run are not counted, so `3/3` can mean all green.
const UNCOUNTED = new Set(['SKIPPED', 'NEUTRAL'])
// An agent in one of these is still out; `idle` and the ended ones are not.
const OUT = new Set(['pending', 'running', 'waiting'])

const prCache = atom({ plugin: 'pulse-live', key: 'prCache' } as const, {} as PrCache, {
  shape: 'pr-cache-1',
})

/** A command's stdout, or undefined when it failed, timed out or is not there. */
const run = async (
  $: EngineInterface,
  argv: readonly string[],
  cwd: string,
  env?: Record<string, string>,
) => {
  const ran = await $.process
    .run(argv, { cwd, timeoutMs: RUN_MS, ...(env === undefined ? {} : { env }) })
    .catch(() => undefined)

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

/** The branch's PR, asked of `gh` at most once a minute per folder and branch. */
const prFor = async ($: EngineInterface, cwd: string, branch: string, now: number) => {
  const key = `${cwd}\n${branch}`
  const held = (await read($, prCache))[key]
  if (held !== undefined && now - held.at < GH_TTL_MS) return held.pr ?? undefined

  const json = await run(
    $,
    ['gh', 'pr', 'view', '--json', 'number,url,state,statusCheckRollup'],
    cwd,
    // Never a question or an update notice: nobody is there to read one.
    { GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1' },
  )
  // No PR, no `gh` and not signed in all read the same: no PR, for a minute.
  const pr = json === undefined ? null : prOf(json)
  await update($, prCache, cache => {
    const { [key]: _, ...rest } = cache

    return Object.fromEntries(Object.entries({ ...rest, [key]: { at: now, pr } }).slice(-CACHED))
  })

  return pr ?? undefined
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

/** Writes this chat's record. Every read that fails leaves its field out. */
const record = async ($: EngineInterface, turn: Auto['turn']) => {
  const [sessionId, cwd, info, home, agents, at] = await Promise.all([
    $.session.id(),
    $.session.cwd(),
    $.session.info(),
    $.env.get('HOME'),
    $.agent.list().catch(() => []),
    $.clock.now(),
  ])
  // A hosted session's disk is not the person's, and no home is nowhere to write.
  if (home === undefined || home === '' || info.isHosted === true) return

  // Two lines: this worktree's git directory, where the skill keeps the
  // board, and the one all worktrees share, whose folder names the product.
  const dirs = await run(
    $,
    ['git', 'rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir'],
    cwd,
  )
  const [gitDir, common] = dirs === undefined ? [] : dirs.split('\n')
  const isRepo = gitDir !== undefined && gitDir !== ''
  const status = isRepo
    ? await run($, ['git', '--no-optional-locks', 'status', '--porcelain=v2', '--branch'], cwd)
    : undefined
  const git = status === undefined ? undefined : gitOf(status)
  const pr = git?.branch === undefined ? undefined : await prFor($, cwd, git.branch, at)
  const board = isRepo
    ? await $.fs.read(`${gitDir}/pulse.json`).then(boardOf, () => undefined)
    : undefined
  const [workspace, surface, socket] = await Promise.all([
    $.env.get('CMUX_WORKSPACE_ID'),
    $.env.get('CMUX_SURFACE_ID'),
    $.env.get('CMUX_SOCKET_PATH'),
  ])
  const now = new Date(at).toISOString()
  // A bare repository has no folder above its git directory: it is the name.
  const root = common === undefined || common === '' ? cwd : common.replace(/\/\.git\/?$/, '')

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
      turn,
      agentsOut: agents.filter(one => OUT.has(one.status)).length,
      lastTurnAt: now,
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

  // One plain write: this API has no rename to make it one step, so a reader
  // can meet the file part written and must keep its last good copy.
  await $.fs.write(
    `${home}/.claude/pulse/sessions/${sessionId}.json`,
    `${JSON.stringify(pulse, null, 2)}\n`,
  )
}

// This mod only watches: every hook passes the event on unchanged, and one
// that fails is skipped, so the session behaves the same with or without it.
export const register: Register = on => {
  // A record from the first moment, so a new chat is there before its first turn.
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await record($, 'idle')

    return started
  }).catch(($, e, next) => next(e))

  // The main conversation's turn end, never a subagent's.
  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    if (e.agentId !== undefined) return done
    await record($, e.reason === 'answer' ? 'idle' : e.reason)

    return done
  }).catch(($, e, next) => next(e))
}
