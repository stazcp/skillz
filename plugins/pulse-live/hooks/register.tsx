import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Auto, Board, Pr, PrCache, PulseRecord, Step, Unit, Usage, View } from '../types'
import { ROOMY, askedOf, bandOf, fit, labelOf, offered, paneOf, rowOf } from './lines'
import type { Answered, Line, Span } from './lines'

// How long a `gh` answer stands, so a fast loop of turns asks once a minute.
const GH_TTL_MS = 60_000
// The most `gh` answers kept, so a session of any length stays small.
const CACHED = 50
// Git is local and is waited for, so it gets little time; `gh` goes to the
// network, and nothing waits for it.
const GIT_MS = 3_000
const GH_MS = 10_000
// How a turn can have ended; `working` is one that has not.
type Ended = Exclude<Auto['turn'], 'working'>
const ENDED: readonly string[] = ['idle', 'aborted', 'error', 'refusal'] satisfies Ended[]
const isEnded = (turn: unknown): turn is Ended => typeof turn === 'string' && ENDED.includes(turn)
// What `gh pr view` says on stderr when the branch has no PR.
const NO_PR = /no pull requests found/i
// Checks that did not run are not counted, so `3/3` can mean all green.
const UNCOUNTED = new Set(['SKIPPED', 'NEUTRAL'])
// An agent in one of these is still out; `idle` and the ended ones are not.
const OUT = new Set(['pending', 'running', 'waiting'])
// `/pulse-live` and the pane it shows, minimizes and hides, which holds the board.
const COMMAND = 'pulse-live'
const PANE = 'pulse-live'
const TITLE = 'Pulse'
const USAGE = 'Usage: /pulse-live, or /pulse-live answer <number or answer>'
// `/pulse-live answer <which>`: the answer by its number or its own words.
const ANSWERS = /^\s*answer(?:\s+(.*?))?\s*$/i
// The fewest cells a drawing is sized to, whatever the surface says it has.
const NARROW = 20
// The band the pane's head sits on: the theme's own fill for the person's
// prompts, a quiet one that each theme, light or dark, keeps its text
// readable on. A surface that has no such colour draws its own.
const BAND = 'userMessageBackground'
// The cells a callout's frame and padding take across.
const FRAME = 4
// The most answers that get a digit to press them by.
const DIGITS = 9
// The ways a chat ends. `unload` is not one: this mod alone was turned off,
// and the chat goes on.
const ENDS: readonly string[] = ['prompt_input_exit', 'clear', 'resume', 'logout', 'other']
const NO_RECORD =
  'No pulse record for this chat. One is written at each turn end, though never in a hosted session.'
// What `/pulse-live` sends, as the person's prompt, when it opens the pane on
// a chat with no board of its own: the words that bring the pulse skill.
const ASK = 'Show the pulse board.'
// What the pane says of that ask, in place of saying there is no board.
const ASKING = 'Asking for a board…'
const BUSY = 'No board yet, and a turn is running: ask for /pulse once it ends.'
const UNASKED = 'Could not ask for a board: ask for /pulse.'
const MISSED =
  'Asked for a board, and none came back. Pulse 0.4.0 or later writes one where this pane reads it: check it is installed and its Bash call allowed, then ask for /pulse.'
const CUT = 'Asked for a board, but the turn ended before one came: open the pane again to ask again.'
// How often an open pane looks for a board written since the record was: a
// board printed mid-turn shows without waiting for the turn to end. Reading
// only; nothing is ever sent on the clock's account.
const POLL_MS = 3_000
// An orc session: one run as orc's agent (`claude --agent orc:orchestrator`),
// or one where orc's skill was loaded (`/orc`). Its pane opens on its own.
const ORC_AGENT = 'orc:orchestrator'
const isOrcSkill = (skill: string, plugin?: string) =>
  skill === 'orc:orc' || (skill === 'orc' && plugin === 'orc')
// A chat id as the pulse skill takes one into a file name; any other is none.
const SAFE_ID = /^[A-Za-z0-9_-]+$/
// What marks the pulse skill's own Bash call: the heredoc its board rides in,
// however its quotes and spaces are written.
const PULSE_CALL = /<<-?\s*['"]?PULSE\b/
// The line pulse 0.6.0's Bash call prints once it has written the board: the
// file, under that call's own `$TMPDIR` (which the sandbox always lets it
// write) or, where that is not the user's alone, under the cache folder. This mod's `$TMPDIR` is not the sandbox's, so the path is taken from
// what the call printed, never worked out here.
const BOARD_LINE = /^pulse-board: (\/[^\n]*)$/m
// A folder only its owner can write, as `ls -ldn` shows it: a folder, not a
// link, with no group or other write bit and no access list (`+`); `@`
// (attributes) and `.` (a security context) give no one else a way in.
const OWN_DIR = /^d....[^w]..[^w].[.@]?$/
// The tools whose calls are watched: the pulse skill's Bash, what a subagent
// writes a file with, and the Skill tool, which loads orc's skill. A hook that
// may hear a tool turns off, for that tool, a web fetch's or search's move to
// the background and a served call's live output, so every other tool is left
// unheard.
// Spelled out, so the engine reads the matcher as these tools and no others.
const WATCHED = ['Bash', 'PowerShell', 'Edit', 'Write', 'NotebookEdit', 'Skill'] as const
// Prompts the engine says the person sent: their Enter at the prompt, their
// Remote Control client, the SDK host's own turn (the desktop app's typed
// prompt), their ping from Slack. Only these, and a plugin's sent as theirs,
// close a question. Any other prompt, and one with no origin at all (a host's
// own notice, an unclassified one, a channel's, a follow-up to an act), leaves
// it open: a question the person must close themselves beats one a notice took.
const THEIRS = new Set(['composer', 'bridge', 'sdk', 'slack-ping'])
/** Whether a prompt is the person's: an origin known to be theirs, and not a notice. */
const isTheirs = (origin: unknown, isMeta: unknown) => {
  const { kind, asUser } = (origin ?? {}) as { kind?: unknown; asUser?: unknown }
  if (isMeta === true || typeof kind !== 'string') return false

  return THEIRS.has(kind) || (kind === 'plugin' && asUser === true)
}
// How many board texts a subagent was seen to write are kept.
const FOREIGN = 20

const prCache = atom({ plugin: 'pulse-live', key: 'prCache' } as const, {} as PrCache, {
  shape: 'pr-cache-1',
})
// This chat's record as last written: what the row and the pane draw. None
// until the first write, and none where nothing is written (a hosted session).
const kept = atom({ plugin: 'pulse-live', key: 'record' } as const, null as PulseRecord | null, {
  shape: 'record-1',
})
// How the pane stands: whole, minimized, or not up. The row is drawn only
// while it is not up, so nothing is on screen twice.
const view = atom({ plugin: 'pulse-live', key: 'view' } as const, 'closed' as View)
// True while a turn of the main conversation runs: no answer is sent then.
const isWorking = atom({ plugin: 'pulse-live', key: 'isWorking' } as const, false)
// What became of the board's question: the answer sent for it, or why a
// press sent none. It names the question, so another question starts clean.
const answered = atom({ plugin: 'pulse-live', key: 'answered' } as const, null as Answered | null, {
  shape: 'answered-1',
})
// What became of the ask for a board `/pulse-live` made, while the chat has
// none: a line for the pane. None once a board is in the record.
const asking = atom({ plugin: 'pulse-live', key: 'asking' } as const, null as string | null)
// The chat whose pane is the person's from now on: opened once on its own in
// an orc session, or already opened or closed by the person. Never opened on
// its own again for that chat, so a pane they closed stays closed.
const autoOpened = atom({ plugin: 'pulse-live', key: 'autoOpened' } as const, null as string | null)
// The chat in which orc's skill was loaded.
const orcSkill = atom({ plugin: 'pulse-live', key: 'orcSkill' } as const, null as string | null)
// What keeps a stale question off screen. A board's question is shown only
// while all three agree: the chat's main conversation wrote that very board
// (`vouched`), in its own pulse Bash call, after the person's last prompt
// (`prompted`), and no subagent's call was seen writing it (`foreign`).
// Anything else, including a board this process never saw written, shows
// with no question.
const prompted = atom(
  { plugin: 'pulse-live', key: 'prompted' } as const,
  null as { sessionId: string; at: number } | null,
  { shape: 'prompted-1' },
)
const vouched = atom(
  { plugin: 'pulse-live', key: 'vouched' } as const,
  null as { sessionId: string; text: string; at: number } | null,
  { shape: 'vouched-1' },
)
const foreign = atom(
  { plugin: 'pulse-live', key: 'foreign' } as const,
  null as { sessionId: string; texts: string[] } | null,
  { shape: 'foreign-1' },
)

/**
 * The session's context fill and cost as the engine itself counts them (the
 * status line's figures), whichever it has; none when it has neither.
 */
const usageOf = (figures: {
  context?: { tokens?: number; window?: number; percent?: number }
  cost?: { usd?: number }
}): Usage | undefined => {
  const isCount = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0
  const { percent, tokens, window } = figures.context ?? {}
  const usd = figures.cost?.usd
  const usage: Usage = {
    ...(isCount(percent) ? { contextPercent: Math.round(percent) } : {}),
    ...(isCount(tokens) ? { contextTokens: tokens } : {}),
    ...(isCount(window) && window > 0 ? { contextWindow: window } : {}),
    ...(isCount(usd) ? { costUsd: usd } : {}),
  }

  return Object.keys(usage).length === 0 ? undefined : usage
}

/** The engine's usage figures now; none from an engine that has no such call. */
const usageNow = ($: EngineInterface) =>
  Promise.resolve()
    .then(() => $.session.usage())
    .then(usageOf)
    .catch(() => undefined)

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
    const { title, units, steps, needsYou, writtenAt, sessionId } = raw
    if (!isText(title) || !Array.isArray(units)) return undefined
    const asked = (needsYou ?? {}) as Record<string, unknown>
    // The model writes its own answers, and one of them may be sent as the
    // person's prompt: a list that is anything but strings is no list.
    const answers = Array.isArray(asked.answers) && asked.answers.every(isText) ? asked.answers : []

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
            needsYou: { question: asked.question, answers },
          }
        : {}),
      ...(isText(writtenAt) ? { writtenAt } : {}),
      ...(isText(sessionId) ? { sessionId } : {}),
    }
  } catch {
    return undefined
  }
}

const basename = (path: string) => path.replace(/\/+$/, '').split('/').at(-1) ?? path

/**
 * Where a chat's board is read from. The file pulse 0.6.0 said it wrote,
 * under its `$TMPDIR`, once a call of it has said so, and then that file
 * alone: a board an older pulse left is not this chat's board once that file
 * is gone. Until then, where a pulse before 0.6.0 kept it: inside a
 * repository, a file of the chat's own in the worktree's git directory,
 * beside the one a pulse before 0.5.0 shared per worktree; outside one, a
 * file of the chat's own under the home folder. A git too old to say where
 * its directory is has neither of those.
 */
const pathsOf = (
  sessionId: string,
  home: string,
  gitDir: string | undefined,
  isRepo: boolean,
  printed: string | undefined,
) =>
  printed !== undefined
    ? [printed]
    : gitDir !== undefined
      ? SAFE_ID.test(sessionId)
        ? [`${gitDir}/pulse/${sessionId}.json`, `${gitDir}/pulse.json`]
        : []
      : isRepo
        ? []
        : [`${home}/.claude/pulse/boards/${sessionId}.json`]

/** The two lines of `git rev-parse`: this worktree's git directory and the shared one, absolute only. */
const gitDirsOf = async ($: EngineInterface, cwd: string) => {
  const dirs = await run(
    $,
    ['git', 'rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir'],
    { cwd, timeoutMs: GIT_MS },
  )
  // A git too old for `--path-format` (before 2.31) prints the flag back and
  // relative paths: only an absolute path is taken.
  const [gitDir, common] = (dirs === undefined ? [] : dirs.split('\n')).map(dir =>
    dir.startsWith('/') ? dir : undefined,
  )

  return { gitDir, common, isRepo: dirs !== undefined }
}

/** Where this chat's board is read from, as the last record found it or afresh; none with no home. */
const boardAtOf = async ($: EngineInterface, sessionId: string) => {
  if (boardAt?.sessionId !== sessionId) {
    const [home, cwd] = await Promise.all([$.env.get('HOME'), $.session.cwd()])
    if (home === undefined || home === '') return undefined
    const { gitDir, isRepo } = await gitDirsOf($, cwd)
    const printed = await learnedOf($, sessionId, home)
    // Kept even when there is no file to look at, so git is not asked again.
    boardAt = { sessionId, paths: pathsOf(sessionId, home, gitDir, isRepo, printed) }
  }

  return boardAt
}

/** Has the chat's main conversation said it writes its board at `path`: read there first from now on. */
const learn = (sessionId: string, path: string) => {
  learned = { sessionId, path }
  if (boardAt?.sessionId === sessionId) {
    boardAt = { sessionId, paths: [path] }
  }
}

/**
 * The text of the first of a chat's board files there is; undefined when none
 * is. A file a pulse call printed is read only while `isOwnBoard` holds.
 */
const textOf = async ($: EngineInterface, paths: readonly string[]) => {
  for (const path of paths) {
    if (printedPaths.has(path) && !(await isOwnBoard($, path))) continue
    const text = await $.fs.read(path).catch(() => undefined)
    if (text !== undefined) return text
  }

  return undefined
}

/**
 * Whether a path is one pulse writes this chat's board to: absolute,
 * `pulse/<this chat's id>.json` (under a `$TMPDIR` or the cache folder),
 * nothing that climbs out, nothing that is not printable. Whose it is,
 * `isOwnBoard` says.
 */
const isBoardPath = (path: unknown, sessionId: string): path is string =>
  isText(path) &&
  SAFE_ID.test(sessionId) &&
  path.startsWith('/') &&
  path.endsWith(`/pulse/${sessionId}.json`) &&
  !path.split('/').includes('..') &&
  !/[\u0000-\u001f\u007f]/.test(path)

/** This user's id, from `id -u`; asked once per process. Undefined when it cannot be told. */
const uidOf = async ($: EngineInterface) => {
  uid ??= run($, ['id', '-u'], { cwd: '/', timeoutMs: GIT_MS }).then(out =>
    out !== undefined && /^\d+\n?$/.test(out) ? Number(out) : undefined,
  )
  const known = await uid
  if (known === undefined) uid = undefined

  return known
}

/**
 * Whether a board file a pulse call printed is this user's own to read, from
 * where no other user could have put or swapped it. One `ls -ldn` of the
 * file, its `pulse` folder and that folder's parent, none of them followed
 * if a link, must show the file a plain file of this user's, and both
 * folders this user's, real folders, with no group or other write bit. A
 * board under a shared folder such as `/tmp` fails. Asked before every read.
 */
const isOwnBoard = async ($: EngineInterface, path: string) => {
  const me = await uidOf($)
  if (me === undefined) return false
  const dir = path.slice(0, path.lastIndexOf('/'))
  const base = dir.slice(0, dir.lastIndexOf('/')) || '/'
  const listed = await run($, ['ls', '-ldn', '--', base, dir, path], { cwd: '/', timeoutMs: GIT_MS })
  const lines = (listed ?? '').split('\n').filter(line => !line.includes(' -> '))
  // A link's line ends with where it leads, so no line names it: it fails.
  const isOwn = (name: string, mode: RegExp) => {
    const [kind, , owner] = lines.find(line => line.endsWith(` ${name}`))?.split(/\s+/) ?? []

    return kind !== undefined && mode.test(kind) && Number(owner) === me
  }

  return isOwn(path, /^-/) && isOwn(dir, OWN_DIR) && isOwn(base, OWN_DIR)
}

/** The board file a pulse Bash call says it wrote, from what `next(e)` gave back; undefined for none. */
const printedOf = (done: unknown, sessionId: string) => {
  const { stdout } = ((done as { result?: unknown } | undefined)?.result ?? {}) as { stdout?: unknown }
  const path = isText(stdout) ? BOARD_LINE.exec(stdout)?.[1] : undefined
  if (!isBoardPath(path, sessionId)) return undefined
  printedPaths.add(path)

  return path
}

/**
 * The board file the chat's main conversation last said it wrote: learned
 * from its pulse call, or from the record an earlier run of this mod left.
 */
const learnedOf = async ($: EngineInterface, sessionId: string, home: string) => {
  if (learned?.sessionId !== sessionId) {
    const path = await $.fs
      .read(recordOf(home, sessionId))
      .then(text => (JSON.parse(text) as Partial<PulseRecord>).boardPath)
      .catch(() => undefined)
    const isPath = isBoardPath(path, sessionId)
    if (isPath) printedPaths.add(path)
    learned = { sessionId, ...(isPath ? { path } : {}) }
  }

  return learned.path
}

const recordOf = (home: string, sessionId: string) => `${home}/.claude/pulse/sessions/${sessionId}.json`

/** The board less its question. */
const unasked = ({ needsYou: _, ...rest }: Board): Board => rest

/**
 * The board a pulse call's own command carries: its heredoc's body, read as
 * the shell reads a quoted one, from the line after the redirect to the line
 * that is the delimiter alone. Undefined when the command holds no whole one.
 */
const boardIn = (command: string) => {
  const start = PULSE_CALL.exec(command)
  const body = start === null ? -1 : command.indexOf('\n', start.index)
  if (start === null || body === -1) return undefined
  const isTabbed = start[0].startsWith('<<-')
  const lines = command.slice(body + 1).split('\n')
  const end = lines.findIndex(line => (isTabbed ? line.replace(/^\t+/, '') : line) === 'PULSE')
  if (end === -1) return undefined

  return boardOf(lines.slice(0, end).join('\n'))
}

/**
 * Whether two boards say the same, setting aside the two fields pulse's call
 * fills in as it writes (`writtenAt`, `sessionId`).
 */
const isSameBoard = (one: Board, other: Board) => {
  const said = ({ writtenAt: _, sessionId: __, ...rest }: Board) => JSON.stringify(rest)

  return said(one) === said(other)
}

/**
 * The chat's board, from the text of its file. None when another chat wrote
 * it, or a subagent of this one. Its question only while it is still open:
 * this very text is the one the chat's main conversation was seen writing,
 * after the person's last prompt. Whatever cannot be told is not open.
 */
const boardFor = async ($: EngineInterface, sessionId: string, text: string | undefined) => {
  const written = text === undefined ? undefined : boardOf(text)
  if (text === undefined || written === undefined || written.sessionId !== sessionId) return undefined
  const [mine, theirs, asked] = await Promise.all([read($, vouched), read($, foreign), read($, prompted)])
  // Kept across chats: a text names its chat, so another chat's never matches.
  if (theirs?.texts.includes(text)) return undefined
  const isOpen =
    mine?.sessionId === sessionId && mine.text === text && (asked?.sessionId !== sessionId || mine.at > asked.at)

  return isOpen || written.needsYou === undefined ? written : unasked(written)
}

/**
 * The record a drawing or a press may use: this chat's own, and its question
 * only when the record was written after the person's last prompt.
 */
const shownOf = async ($: EngineInterface): Promise<PulseRecord | null> => {
  const [held, sessionId, asked] = await Promise.all([read($, kept), $.session.id(), read($, prompted)])
  if (held === null || held.sessionId !== sessionId) return null
  const isStale = asked?.sessionId === sessionId && asked.at >= Date.parse(held.updatedAt)

  return isStale && held.board?.needsYou !== undefined ? { ...held, board: unasked(held.board) } : held
}

/** Notes the person's prompt: every question asked before it is closed. */
const prompt = async ($: EngineInterface) => {
  const [sessionId, at] = await Promise.all([$.session.id(), $.clock.now()])
  await update($, prompted, () => ({ sessionId, at }))
  await update($, kept, held =>
    held?.sessionId === sessionId && held.board?.needsYou !== undefined ? { ...held, board: unasked(held.board) } : held,
  )
}

/**
 * The chat's name as the person last set it with `/rename`: the last
 * `custom-title` line of its transcript. Read afresh each time, so a rename
 * shows at the next write; none for a chat never renamed.
 */
const nameOf = async ($: EngineInterface, transcriptPath: string, sessionId: string, cwd: string) => {
  if (transcriptPath === '') return undefined
  const lines = await run($, ['grep', '-F', '"type":"custom-title"', transcriptPath], { cwd, timeoutMs: GIT_MS })
  for (const line of (lines ?? '').split('\n').reverse()) {
    try {
      const { customTitle, sessionId: of } = JSON.parse(line) as Record<string, unknown>
      if (isText(customTitle) && customTitle.trim() !== '' && (of === undefined || of === sessionId)) {
        named = { sessionId, name: customTitle.trim() }

        return named.name
      }
    } catch {
      // Not a line of JSON: the next one up.
    }
  }

  // A transcript keeps a rename once written, so a read that finds none (one
  // that ran out of time on a long transcript, say) keeps the name last found.
  return named?.sessionId === sessionId ? named.name : undefined
}

// The chat's name as last read from its transcript.
let named: { sessionId: string; name: string } | undefined
// How this chat's last turn ended and when, for a rewrite that comes after it.
let last: { sessionId: string; turn: Ended; lastTurnAt: string } | undefined
// The turn this chat has running, and since when; none between turns.
let running: { sessionId: string; since: string } | undefined
// One write at a time, so two never cross in the file.
let writing: Promise<unknown> = Promise.resolve()
// The chat that last ended in this process, whose record is closed: nothing
// still on its way (a rewrite waiting on `gh`, say) is to open it again.
let ended: string | undefined
// Where the last record looked for its chat's board, for the open pane to look again.
let boardAt: { sessionId: string; paths: string[] } | undefined
// The board file the chat's main conversation last said it wrote, under its
// own `$TMPDIR`; looked for once per chat, so `path` absent is none yet.
let learned: { sessionId: string; path?: string } | undefined
// Every board file a pulse call printed: read only once `isOwnBoard` says so.
const printedPaths = new Set<string>()
// This user's id, as `id -u` says.
let uid: Promise<number | undefined> | undefined
// Main pulse calls running now, and how many have started: a subagent call
// that any of them overlapped cannot say who left the board, so marks none.
let pulseCalls = 0
let pulseSeq = 0
// How many chats have ended in this process: a pulse call its chat's end
// overlapped vouches for nothing.
let endSeq = 0
// True while the open pane looks for a board on the clock.
let isWatching = false

/**
 * Writes this chat's record, and answers with the chat, folder and branch it
 * is on. Every read that fails leaves its field out. `turn` is `working` as
 * a turn starts, or how one just ended; with none (a start, a rewrite) the
 * record keeps what it said. `only` names the chat a rewrite is for: by the
 * time it runs, a /clear or a resume may have put another in its place, and
 * then nothing is written.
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
  // A chat that has ended has its last record, marked so: a rewrite still on
  // its way (one waiting on `gh`, say) is not to undo that.
  if (sessionId === ended) return undefined

  const file = recordOf(home, sessionId)
  const now = new Date(at).toISOString()
  if (turn === 'working') running = { sessionId, since: now }
  else if (turn !== undefined) {
    last = { sessionId, turn, lastTurnAt: now }
    running = undefined
  }
  // Another chat in this process (a /clear, a resume) is not this one.
  if (last?.sessionId !== sessionId) last = undefined
  if (running?.sessionId !== sessionId) running = undefined
  // A start after a reload or a resume: the record on disk knows the last turn.
  last ??= await $.fs
    .read(file)
    .then(text => {
      const { auto } = JSON.parse(text) as Partial<PulseRecord>

      // A record left saying `working` is of a turn that never ended here.
      return auto !== undefined && isEnded(auto.turn) && typeof auto.lastTurnAt === 'string'
        ? { sessionId, turn: auto.turn, lastTurnAt: auto.lastTurnAt }
        : undefined
    })
    .catch(() => undefined)
  // A chat with no turn yet is idle since it started.
  last ??= { sessionId, turn: 'idle', lastTurnAt: now }

  // This worktree's git directory, where the skill keeps the board, and the
  // one all worktrees share, whose folder names the product. A git too old to
  // give them as absolute paths leaves the record the branch facts, no board,
  // and the session's folder for its product.
  const { gitDir, common, isRepo } = await gitDirsOf($, cwd)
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
  const printed = await learnedOf($, sessionId, home)
  const boardPaths = pathsOf(sessionId, home, gitDir, isRepo, printed)
  // The board is this chat's only when this chat wrote it: another chat's
  // board, and the question on it, is not carried into this record.
  const board = await boardFor($, sessionId, await textOf($, boardPaths))
  boardAt = { sessionId, paths: boardPaths }
  const name = await nameOf($, info.transcriptPath, sessionId, cwd)
  // The pane as it actually stands: one the engine no longer has (closed by
  // its mark, or gone with a /clear) is not up, and one it has but nobody
  // sees is not on screen.
  const up = await $.ui
    .panes()
    .then(panes => panes.find(one => one.id === PANE))
    .catch(() => undefined)
  if (up === undefined) await update($, view, () => 'closed' as const).catch(() => undefined)
  const shown_ = await read($, view)
  const pane: View = up !== undefined && up.isShown && up.isPlaced ? shown_ : 'closed'
  const [workspace, surface, socket, usage] = await Promise.all([
    $.env.get('CMUX_WORKSPACE_ID'),
    $.env.get('CMUX_SURFACE_ID'),
    $.env.get('CMUX_SOCKET_PATH'),
    usageNow($),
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
      turn: running === undefined ? last.turn : 'working',
      ...(running === undefined ? {} : { turnStartedAt: running.since }),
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
    pane,
    ...(name === undefined ? {} : { name }),
    ...(board === undefined ? {} : { board }),
    ...(printed === undefined ? {} : { boardPath: printed }),
    ...(usage === undefined ? {} : { usage }),
  }

  // The chat may have ended while git was read: its record is then no longer
  // this process's to draw, nor its file's to take without its end.
  if (sessionId === ended) return undefined
  // Kept for the row and the pane first, which draw it whether or not the
  // disk takes the file.
  await update($, kept, () => pulse).catch(() => undefined)
  // A board has come: there is nothing left to say about asking for one.
  if (board !== undefined) await update($, asking, () => null).catch(() => undefined)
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
 * Marks a chat's record ended: when, and no longer in any terminal, so a
 * reader does not point at a surface the chat has left. The file as it
 * stands is all this reads, since the chat may already be another's.
 */
const end = ($: EngineInterface, sessionId: string, isEnd = true) => {
  const next = writing.then(async () => {
    const [home, at] = await Promise.all([$.env.get('HOME'), $.clock.now()])
    if (home === undefined || home === '') return
    const file = recordOf(home, sessionId)
    const pulse = JSON.parse(await $.fs.read(file)) as PulseRecord
    const now = new Date(at).toISOString()
    // This mod alone turned off: the chat goes on, with no pane drawn for it.
    if (!isEnd) {
      await $.fs.write(file, `${JSON.stringify({ ...pulse, updatedAt: now, pane: 'closed' }, null, 2)}\n`)

      return
    }
    const { terminal: _, turnStartedAt: __, ...auto } = pulse.auto
    // A turn cut off by the end did not answer.
    const turn = auto.turn === 'working' ? 'aborted' : auto.turn
    const gone: PulseRecord = {
      ...pulse,
      updatedAt: now,
      pane: 'closed',
      auto: { ...auto, turn, endedAt: now },
    }
    await $.fs.write(file, `${JSON.stringify(gone, null, 2)}\n`)
  })
  writing = next.catch(() => undefined)

  return writing
}

/**
 * Writes the record from what is at hand, which is all the event waits for,
 * then lets `gh` be asked behind it: a new answer writes the record again,
 * for the chat that asked and no other.
 */
const record = async ($: EngineInterface, turn?: Auto['turn']) => {
  const on = await queued($, turn)
  // A pane still up for a chat that a /clear or a resume put in its place
  // looks for that chat's board from its first turn.
  if ((await read($, view)) !== 'closed') watch($)
  if (on?.branch === undefined) return
  const { sessionId, cwd, branch } = on
  void refresh($, cwd, branch)
    .then(isNew => (isNew ? queued($, undefined, sessionId) : undefined))
    .catch(() => undefined)
}

/**
 * Sets how the pane stands and writes it into the record at once, so the
 * pulse skill knows whether a board it writes is on screen. A pane that is
 * up looks for a new board on the clock.
 */
const show = async ($: EngineInterface, next: View) => {
  await update($, view, () => next)
  await queued($).catch(() => undefined)
  if (next !== 'closed') watch($)
}

/**
 * While the pane is up, looks for a board written since the record was,
 * every few seconds, and rewrites the record when one has come. It reads and
 * never sends. It stops once the pane is not up or the chat is another.
 */
const watch = ($: EngineInterface) => {
  if (isWatching) return
  isWatching = true
  const stop = () => {
    isWatching = false
  }
  const tick = async () => {
    const [shown, held, sessionId] = await Promise.all([read($, view), read($, kept), $.session.id()])
    const at = boardAt
    const isNone = at?.sessionId !== sessionId || at.paths.length === 0
    if (shown === 'closed' || sessionId === ended || held?.sessionId !== sessionId || isNone) {
      return stop()
    }
    const board = await boardFor($, sessionId, await textOf($, at.paths))
    if (board !== undefined && JSON.stringify(board) !== JSON.stringify(held.board)) {
      await queued($, undefined, sessionId)
    }
    $.clock.after(POLL_MS, () => void tick().catch(stop))
  }
  $.clock.after(POLL_MS, () => void tick().catch(stop))
}

/** Marks this chat's pane as the person's: it is not opened on its own again. */
const settle = async ($: EngineInterface) => {
  const sessionId = await $.session.id()
  await update($, autoOpened, () => sessionId)
}

/**
 * In an orc session, opens the pane once per chat, as `/pulse-live` does but
 * asking for no board: nothing is sent that the person did not send. A pane
 * no surface draws yet stays open in the engine, and is taken as shown at the
 * first turn a surface draws it. Never again once it has been shown, or once
 * the person has opened or closed it, so a closed pane stays closed.
 */
const autoOpen = async ($: EngineInterface) => {
  const [sessionId, done, skilled, info] = await Promise.all([
    $.session.id(),
    read($, autoOpened),
    read($, orcSkill),
    $.session.info(),
  ])
  if (done === sessionId || sessionId === ended) return
  if (info.agentType !== ORC_AGENT && skilled !== sessionId) return
  const up = (await $.ui.panes()).find(pane => pane.id === PANE)
  const isPlaced = up === undefined ? (await $.ui.open({ id: PANE, title: TITLE })).isPlaced : up.isPlaced
  if (!isPlaced) return
  await update($, autoOpened, () => sessionId)
  // A pane already up as the person left it (minimized, say) stays as it is.
  if ((await read($, view)) === 'closed') await show($, 'full')
}

/** Orc's skill was loaded in this chat: it is an orc session, and its pane opens. */
const orcLoaded = ($: EngineInterface) =>
  $.session
    .id()
    .then(sessionId => update($, orcSkill, () => sessionId))
    .then(() => autoOpen($))
    .catch(() => undefined)

/**
 * True while a turn of the main conversation runs, by its own start and end.
 * Never the engine's `busy`, which background agents keep up too, and an
 * answer is not to wait on them.
 */
const isBusy = ($: EngineInterface) => read($, isWorking)

/**
 * Sends a prompt as the person's, with their act as its consent, and says
 * whether the session took it. An engine from before a prompt could carry
 * consent refuses the call; it then goes without, in their words. Throws when
 * the engine refuses both.
 */
const submitAs = async ($: EngineInterface, text: string, consent: string) => {
  const once = async (withConsent: boolean) => {
    const args = { text, asUser: true, ...(withConsent ? { consent } : {}) }
    const entered = await $.prompt.submit(args as Parameters<typeof $.prompt.submit>[0])

    return entered.drop === undefined
  }
  const isTaken = await once(true).catch(() => once(false))
  // It is the person's prompt: what was asked before it is answered.
  if (isTaken) await prompt($).catch(() => undefined)

  return isTaken
}

/**
 * Sends one of the answers the board offers as the person's next prompt, and
 * says in one line what happened. `pick` is the answer's place among them or
 * its own words; nothing else is ever sent. `act` is the person's act this
 * answers, in words. `drawn` names the question a button was drawn for,
 * which may no longer be the board's.
 *
 * The answer is marked sent before it goes, so a second press finds it
 * taken; a send that fails takes the mark off again.
 *
 * It goes with the person's act as its consent, so the turn it starts counts
 * as theirs (`submitAs`). From a command's own hook (`isHeld`) the engine
 * refuses any prompt, which would wait on the command: there it goes once
 * the hook has answered.
 */
const send = async (
  $: EngineInterface,
  pick: number | string,
  { act, drawn, isHeld = false }: { act: string; drawn?: string; isHeld?: boolean },
) => {
  const [mine, sessionId] = await Promise.all([shownOf($), $.session.id()])
  // Only this chat's own record, and a question still open on it, may be answered.
  const key = askedOf(mine)
  const answers = offered(mine)
  if (key === undefined || answers.length === 0) {
    return 'Nothing to answer: the board has no question with answers to pick from.'
  }
  // Why nothing was sent, for the pane. An answer already sent for this
  // question stays sent: a reason never brings its buttons back.
  const say = async (note: string) => {
    await update($, answered, was =>
      was?.key === key && was.sent !== undefined ? { ...was, note } : { key, note },
    )

    return note
  }
  if (drawn !== undefined && drawn !== key) return say('The board has changed: nothing sent.')
  // A number is the answer's place, as the pane numbers them, even where an
  // answer is itself a number; anything else is an answer's own words.
  const said = typeof pick === 'string' ? pick.trim().toLowerCase() : undefined
  const place = typeof pick === 'number' ? pick : /^\d+$/.test(said ?? '') ? Number(said) - 1 : undefined
  const answer =
    place === undefined ? answers.find(one => one.trim().toLowerCase() === said) : answers[place]
  if (answer === undefined) {
    const list = answers.map((one, i) => `${i + 1}: ${labelOf(one)}`).join(', ')

    return `Not an answer the board offers. It offers: ${list}.`
  }
  const sent = async () => {
    const was = await read($, answered)

    return was?.key === key ? was.sent : undefined
  }
  const before = await sent()
  if (before !== undefined) return `Already sent: ${labelOf(before)}.`
  if (await isBusy($)) return say('A turn is running: answer once it ends.')

  let isMine = false
  await update($, answered, was => {
    isMine = !(was?.key === key && was.sent !== undefined)

    return isMine ? { key, sent: answer } : was
  })
  if (!isMine) return `Already sent: ${labelOf((await sent()) ?? answer)}.`

  const label = labelOf(answer)
  // The one reason that takes the mark off: this send did not go.
  const failed = async () => {
    const note = `Could not send "${label}". Try again.`
    await update($, answered, () => ({ key, note }))

    return note
  }
  const consent = `${act}, to answer "${labelOf(mine?.board?.needsYou?.question ?? '')}"`
  const go = async () => ((await submitAs($, answer, consent).catch(() => false)) ? `sent: ${label}` : failed())
  if (!isHeld) return go()
  // A command's hook holds the turn a prompt would wait on, and the engine
  // refuses one from there: it goes once the command has answered, if this
  // is still the chat and no turn has started since.
  $.clock.after(0, async () => {
    if ((await $.session.id()) !== sessionId || (await isBusy($))) {
      await update($, answered, () => ({ key, note: 'A turn started first: nothing sent.' }))

      return
    }
    await go()
  })

  return `sending: ${label}`
}

/**
 * Asks the model for a board, as the person's own prompt, when `/pulse-live`
 * opens the pane on a chat that has a record and no board of its own. Says
 * what it did: `asked`, `asking` (one is already out, and no turn has ended
 * since), or `no`. Called only from the command, so the ask is the person's;
 * never while a turn runs, never on the clock's own account. The engine
 * refuses a prompt from a command's hook, so it goes once the command has
 * answered, and only if this is still the chat, no turn has started and the
 * pane is still up.
 */
const ask = async ($: EngineInterface): Promise<'asked' | 'asking' | 'no'> => {
  const [held, sessionId, was] = await Promise.all([read($, kept), $.session.id(), read($, asking)])
  if (held === null || held.sessionId !== sessionId || held.board !== undefined) return 'no'
  // One ask out at a time: another only once a turn has ended since.
  if (was === ASKING) return 'asking'
  if (await isBusy($)) {
    await update($, asking, () => BUSY)

    return 'no'
  }
  await update($, asking, () => ASKING)
  $.clock.after(0, async () => {
    const [now, shown] = await Promise.all([$.session.id(), read($, view)])
    if (now !== sessionId || (await read($, asking)) !== ASKING) return
    // Hidden before it went: nothing is asked for a pane nobody sees.
    if (shown === 'closed') {
      await update($, asking, () => null)

      return
    }
    if (await isBusy($)) {
      await update($, asking, () => BUSY)

      return
    }
    const isTaken = await submitAs(
      $,
      ASK,
      `Typed /${COMMAND}, which opens the pulse board and asks for one when the chat has none`,
    ).catch(() => false)
    if (!isTaken) await update($, asking, () => UNASKED)
  })

  return 'asked'
}

/** A span's style as a Text takes it, with nothing left `undefined`. */
const styleOf = ({ color, isDim, isBold }: Span) => ({
  ...(color === undefined ? {} : { color }),
  ...(isDim === true ? { dimColor: true } : {}),
  ...(isBold === true ? { weight: 'bold' as const } : {}),
})

// This mod watches: every hook passes its event on unchanged, and one that
// fails is skipped, so the session behaves the same with or without it. The
// one thing it does is at the person's own press or command: it sends the
// answer they picked, from those the board offers, as their next prompt.
export const register: Register = on => {
  // The process starting, or this mod loading: a chat opened here has its
  // record before its first turn. One begun by /clear gets it as its first
  // turn starts.
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    // Whatever chat this is, the engine has just said it is live.
    ended = undefined
    // The command first, so a record that cannot be written costs no command.
    await $.command
      .register({
        name: COMMAND,
        description: 'Show the pulse board in a pane, minimize it, hide it; or answer its question',
        argumentHint: '[answer <number or answer>]',
      })
      .catch(() => undefined)
    // A pane outlives a reload of this mod, and a turn does not wait for one:
    // what is kept about either is put right by what the engine says now.
    const isUp = await $.ui
      .panes()
      .then(panes => panes.some(pane => pane.id === PANE))
      .catch(() => false)
    if (!isUp) await update($, view, () => 'closed' as const).catch(() => undefined)
    else if ((await read($, view)) !== 'closed') watch($)
    // A turn's end missed while this mod was off would leave every answer
    // refused. An engine that says the session is not busy settles it; one
    // that does not say leaves what is kept.
    const { state } = (await $.session.info()) as { state?: { status?: string } }
    if (state?.status === 'idle' || state?.status === 'waiting') {
      await update($, isWorking, () => false).catch(() => undefined)
    }
    // The engine's `busy` is not read as a main turn: background agents keep
    // it up too, and a flag set from it would hold every answer back.
    await record($)
    await autoOpen($).catch(() => undefined)

    return started
  }).catch(($, e, next) => next(e))

  // A /clear or a resume puts another chat in this process, with no start of
  // its own: the row goes, and comes back with that chat's first record.
  // However a chat ends (the person leaves, a /clear, a resume, the process
  // told to stop), its record says so.
  on('session.end', async ($, e, next) => {
    if (ENDS.includes(e.reason)) {
      ended = e.sessionId
      endSeq += 1
      // Its board is from before a resume if the chat comes back: it asks nothing.
      await update($, vouched, was => (was?.sessionId === e.sessionId ? null : was)).catch(() => undefined)
    }
    if (e.reason === 'clear' || e.reason === 'resume') {
      await update($, kept, () => null)
      await update($, answered, () => null)
      await update($, isWorking, () => false)
      await update($, asking, () => null)
    }
    if (ENDS.includes(e.reason)) await end($, e.sessionId)
    // This mod alone turned off: its pane is drawn by nothing from now on.
    else if (e.reason === 'unload') {
      // Nothing draws the pane from now on, and nothing looks for boards.
      await update($, view, () => 'closed' as const).catch(() => undefined)
      await end($, e.sessionId, false).catch(() => undefined)
    }

    return next(e)
  }).catch(($, e, next) => next(e))

  // `/pulse-live` shows the whole board in a pane, minimizes it, then hides
  // it. The engine's own list says whether the pane is on screen, so one the
  // person closed by its mark is shown again, not "hidden" a second time.
  // One that is open and unseen (behind another pane's tab, or drawn by no
  // surface yet) is closed and opened anew, which is what brings a pane to
  // the front: opening an open one leaves it where it is.
  // `/pulse-live answer <which>` sends one of the board's answers instead.
  on('command.run', { command: COMMAND }, async ($, e) => {
    const which = ANSWERS.exec(e.args)
    // The person has the pane in hand: it is not opened on its own after this.
    if (which === null) await settle($).catch(() => undefined)
    if (which !== null) {
      if (which[1] === undefined) return { text: USAGE }
      const act = `Typed /${COMMAND} ${e.args.trim()}`

      return { text: await send($, which[1], { act, isHeld: true }) }
    }
    if (e.args.trim() !== '') return { text: USAGE }

    const up = (await $.ui.panes()).find(pane => pane.id === PANE)
    const isSeen = up !== undefined && up.isShown && up.isPlaced
    if (isSeen && (await read($, view)) !== 'compact') {
      await show($, 'compact')

      return { text: 'Pulse board minimized. /pulse-live hides it.' }
    }
    if (up !== undefined) await $.ui.close({ id: PANE })
    if (isSeen) {
      await show($, 'closed')

      return { text: 'Pulse board hidden.' }
    }
    const opened = await $.ui.open({ id: PANE, title: TITLE })
    await show($, opened.isPlaced ? 'full' : 'closed')
    if (!opened.isPlaced) return { text: `Pulse board opened, but nothing draws it here yet: ${opened.reason}` }
    // A pane with no board in it asks for one, so `/pulse` need not follow.
    const asked = await ask($).catch(() => 'no' as const)

    return {
      text:
        asked === 'asked'
          ? 'Pulse board shown, and a board asked for. /pulse-live minimizes it.'
          : asked === 'asking'
            ? 'Pulse board shown; a board is already asked for. /pulse-live minimizes it.'
            : 'Pulse board shown. /pulse-live minimizes it.',
    }
  }).catch(() => ({ text: 'Pulse board: that could not be done.' }))

  // The person's own close, by the pane's mark or its key: the row comes back.
  on('ui.close', async ($, e, next) => {
    if (e.id === PANE) {
      // Not the mod's own unload: a reload keeps what the person did.
      if (e.origin?.kind !== 'unload') await settle($).catch(() => undefined)
      await show($, 'closed')
    }

    return next(e)
  }).catch(($, e, next) => next(e))

  // The person's prompt, typed or sent from elsewhere as theirs, closes the
  // board's question: a typed answer is an answer too. Only a prompt known to
  // be theirs (`isTheirs`): not a notice the session got (an agent done, a
  // timer, a host's "finished a turn"), not one of no known origin, and not
  // `/pulse-live` itself. Only such a prompt is the last prompt a board must
  // be newer than (`prompted`), so a notice neither closes nor stales one.
  on('prompt.submit', async ($, e, next) => {
    const isPerson = isTheirs(e.origin, (e as { isMeta?: unknown }).isMeta)
    if (isPerson && e.command?.name !== COMMAND) {
      await prompt($).catch(() => undefined)
      // The record on disk too, for a prompt that starts no turn of its own.
      void queued($).catch(() => undefined)
    }
    const done = await next(e)
    // The person's own `/orc:orc`, heard whether or not `skill.prompt` is.
    // Theirs as `isTheirs` says: one of no known origin, or a channel's,
    // does not open the pane here (`skill.prompt` still does if it loads).
    const isOrc = e.command !== undefined && isOrcSkill(e.command.name)
    if (isPerson && isOrc && (done as { drop?: unknown }).drop === undefined) {
      await orcLoaded($)
    }

    return done
  })

  // Who wrote the board. Subagents share the chat's id, so the file alone
  // cannot say. The main conversation's own pulse call vouches for the board
  // it leaves only when that is the board its own command carries: a write
  // by a subagent (or anything else) that lands while it runs leaves a board
  // the call did not say, and nothing is vouched. So subagent calls running
  // alongside take nothing away. Any subagent call that leaves the board
  // changed, with no main pulse call alongside, marks that board as not this
  // chat's. A pulse call that says
  // where it wrote the board is taken at its word for where, so the file is
  // found wherever its `$TMPDIR` is. And the main conversation's Skill call
  // that loads orc's skill makes the chat an orc session, as `skill.prompt`
  // does where it is heard. Passes every call on unchanged, and runs it once.
  on('tool.call', { tool: WATCHED }, async ($, e, next) => {
    // Taken before anything is awaited: a chat that ends from here on ends
    // while the call runs.
    const ends = endSeq
    const isMain = e.agentId === undefined
    if (e.tool === 'Skill') {
      const done = await next(e)
      const { skill } = e as { skill?: unknown }
      if (isMain && isText(skill) && isOrcSkill(skill) && (done as { deny?: unknown }).deny === undefined) {
        await orcLoaded($)
      }

      return done
    }
    const command = (e as { command?: unknown }).command
    const isBash = e.tool === 'Bash' && typeof command === 'string' && PULSE_CALL.test(command)
    const isPulse = isMain && isBash
    const isSub = !isMain
    if (!isPulse && !isSub) return next(e)
    const [sessionId, since] = await Promise.all([
      $.session.id().catch(() => undefined),
      $.clock.now().catch(() => undefined),
    ])
    const at = sessionId === undefined ? undefined : await boardAtOf($, sessionId).catch(() => undefined)
    if (sessionId === undefined || since === undefined || at === undefined) return next(e)
    const look = () => textOf($, at.paths).catch(() => undefined)
    // The board a call left: the file it said it wrote, else the first known.
    // One it said it wrote is changed by it, whatever was there before.
    const left = async (done: unknown, before: string | undefined) => {
      const said = isBash ? printedOf(done, sessionId) : undefined
      // A file that is not this user's own to read is as good as none said.
      const printed = said !== undefined && (await isOwnBoard($, said).catch(() => false)) ? said : undefined
      const after = printed === undefined ? await look() : await textOf($, [printed]).catch(() => undefined)

      return { printed, after, isChanged: after !== undefined && (printed !== undefined || after !== before) }
    }
    // Counted before the board is read, so a call that starts and ends while
    // it is read is seen.
    if (isSub) {
      const [isAlone, pulses] = [pulseCalls === 0, pulseSeq]
      const before = await look()
      const done = await next(e)
      const { after, isChanged } = await left(done, before)
      // A main pulse call alongside may be what changed it: that call vouches
      // for nothing, so the board shows and asks nothing.
      const isSubOnly = isAlone && pulseCalls === 0 && pulses === pulseSeq
      if (isSubOnly && isChanged && after !== undefined) {
        await update($, foreign, was => ({
          sessionId,
          texts: [...(was?.texts ?? []), after].slice(-FOREIGN),
        })).catch(() => undefined)
      }

      return done
    }
    // The board the call says it writes: the one in its own heredoc.
    const meant = isText(command) ? boardIn(command) : undefined
    pulseCalls += 1
    pulseSeq += 1
    let done
    let before
    try {
      before = await look()
      done = await next(e)
    } finally {
      pulseCalls -= 1
    }
    const { printed, after, isChanged } = await left(done, before)
    const isLive = ends === endSeq
    // Where the chat's board is from now on: the record carries it, for a
    // reload of this mod and for any other reader.
    if (printed !== undefined && isLive) learn(sessionId, printed)
    const found = after === undefined ? undefined : boardOf(after)
    const isMeant = meant !== undefined && found !== undefined && isSameBoard(meant, found)
    if (isLive) {
      // The call replaces whatever was vouched before: a board it did not
      // leave as it said leaves nothing vouched, so an older board copied
      // back over the file cannot bring that board's question back.
      // Stamped with when the call began: a prompt sent while it ran is later.
      const text = isChanged && isMeant ? after : undefined
      await update($, vouched, was =>
        text !== undefined ? { sessionId, text, at: since } : was?.sessionId === sessionId ? null : was,
      ).catch(() => undefined)
      void queued($, undefined, sessionId).catch(() => undefined)
    }

    return done
  })

  // The engine says the session has nothing running: no main turn is either,
  // so a turn end this mod missed holds nothing back.
  on('session.state', async ($, e, next) => {
    const { status } = e as { status?: string }
    if (status === 'idle' || status === 'waiting') await update($, isWorking, () => false)

    return next(e)
  }).catch(($, e, next) => next(e))

  // The engine measured the session and its context or cost moved: the record
  // takes the new figures, between the turn ends that write it anyway.
  // An engine from before this event refuses the hook: the turn ends still
  // carry the figures there.
  try {
    on('session.measure', async ($, e, next) => {
      const done = await next(e)
      if (!(e.changed ?? []).some(unit => unit === 'context' || unit === 'cost')) return done
      const [held, sessionId] = await Promise.all([read($, kept), $.session.id()])
      const usage = usageOf(e)
      if (held?.sessionId === sessionId && JSON.stringify(held.usage) !== JSON.stringify(usage)) {
        void queued($, undefined, sessionId).catch(() => undefined)
      }

      return done
    }).catch(($, e, next) => next(e))
  } catch {
    // No such event here.
  }

  // A turn of the main conversation begins: no answer is sent until it ends.
  // The record says so too, so a reader tells a running turn from an idle one.
  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      await update($, isWorking, () => true)
      await record($, 'working')
      // A pane that no surface drew at the start is shown once one does.
      await autoOpen($).catch(() => undefined)
    }

    return next(e)
  }).catch(($, e, next) => next(e))

  // Orc's skill loaded in this chat makes it an orc session: the pane opens.
  // Managed settings can put a hook of their own ahead of this one that
  // answers without passing it on, so the Skill tool's call and the person's
  // own `/orc:orc` are heard too.
  on('skill.prompt', async ($, e, next) => {
    const done = await next(e)
    // After the skill's own answer: a failure here is this mod's alone.
    if (isOrcSkill(e.skill, e.pluginName)) await orcLoaded($)

    return done
  }).catch(($, e, next) => next(e))

  // The main conversation's turn end, never a subagent's.
  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    if (e.agentId !== undefined) return done
    await update($, isWorking, () => false)
    // Why a press sent nothing was about the turn that just ended.
    await update($, answered, was => {
      if (was?.note === undefined) return was

      return was.sent === undefined ? null : { key: was.key, sent: was.sent }
    })
    await record($, e.reason === 'answer' ? 'idle' : e.reason)
    // The turn a board was asked for has ended with none in the record.
    // A turn that kept a board from being asked for is over: the pane says so no longer.
    const was = await read($, asking)
    if (was === BUSY) await update($, asking, () => null)
    // Ended with no board: blamed on pulse only when the turn answered.
    if (was === ASKING && (await read($, kept))?.board === undefined) {
      await update($, asking, () => (e.reason === 'answer' ? MISSED : CUT))
    }

    return done
  }).catch(($, e, next) => next(e))

  // One row above the prompt, from the record as last written:
  //   ◆ lumen  Search rework  ✔3 ▶1 ✖1  needs you: Fix locale here or later?
  // or, with no board, what code read for free. The band asks each plugin
  // for its own row, so another's (orc-ledger's, say) stands beside this one.
  // While the pane is up it has all of this, and the row is not drawn.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const held = await shownOf($)
    const isUp = (await read($, view)) !== 'closed'
    if (e.props.hasSurvey || held === null || isUp) return next(e)

    const { Box, Text } = $.ui.resolve(e)
    const width = Math.max(NARROW, e.props.bodyColumns)
    // How to answer is not said of a question already answered.
    const was = await read($, answered)
    const isOpen = !(was !== null && was.key === askedOf(held) && was.sent !== undefined)
    const row = fit(rowOf(held, e.props.isWorking, isOpen ? width : 0), width)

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

  // The pane `/pulse-live` opens: the board, sized to where the surface
  // seated it. Beside the transcript it is whole; above the prompt, where
  // rows are scarce, its tables are cut to what matters now; minimized, it
  // is a few lines. As a widget (a minimized pane on the desktop app) it is
  // the row, which reads at a glance.
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Link, Button } = $.ui.resolve(e)
    const held = await shownOf($)
    const isCompact = (await read($, view)) === 'compact'
    const was = (await read($, answered)) ?? undefined
    const note = (await read($, asking)) ?? undefined
    const width = Math.max(NARROW, e.props.bodyColumns)
    const lines: Line[] =
      held === null
        ? [{ spans: [{ text: NO_RECORD, isDim: true }], isWrapped: true }]
        : e.props.placement === 'widget'
          ? [{ spans: rowOf(held, undefined) }]
          : paneOf(held, {
              width,
              isCompact,
              isShort: e.props.placement === 'inline',
              ...(was === undefined ? {} : { answered: was }),
              ...(note === undefined ? {} : { asking: note }),
            })
    // The question the buttons are drawn for: a press checks it is still the board's.
    const drawn = askedOf(held)

    // On one monospaced face everywhere, so the tables' columns line up off
    // the terminal too. Each line is one Text, so a long one wraps as prose
    // does and a table's is cut at the edge, links and all. The head sits on
    // a band of its own, and a callout's lines in a frame of the warning
    // colour, the frame and its padding taking `FRAME` cells.
    const drawLine = (line: Line, room: number) => {
      const { spans, isWrapped, isHead, choices, callout } = line
      if (callout !== undefined) {
        return (
          <Box flexDirection="column" borderStyle="round" borderColor="warning" paddingX={1}>
            {callout.map(line => drawLine(line, Math.max(NARROW, room - FRAME)))}
          </Box>
        )
      }
      if (choices !== undefined) {
        return (
          <Box gap={2}>
            {choices.map(({ index, label }) => (
              <Button
                key={`answer-${index + 1}`}
                label={label}
                plain
                {...(index < DIGITS ? { hotkey: String(index + 1) } : {})}
                onPress={() =>
                  send($, index, {
                    act: `Pressed "${label}" on the pulse board`,
                    ...(drawn === undefined ? {} : { drawn }),
                  })
                }
              />
            ))}
          </Box>
        )
      }
      const textsOf = (shown: readonly Span[]) =>
        shown.map(span =>
          span.href === undefined ? (
            <Text {...styleOf(span)}>{span.text}</Text>
          ) : (
            <Link href={span.href} label={span.text} />
          ),
        )
      if (isHead !== true) {
        return (
          <Box>
            <Text wrap={isWrapped === true ? 'wrap' : 'truncate-end'}>
              {spans.length === 0 && ' '}
              {textsOf(isWrapped === true ? spans : fit(spans, room))}
            </Text>
          </Box>
        )
      }
      // The head on its band: the title at the left, cut first; at the right
      // the context fill and cost, then the pane's own control, short where
      // room is.
      const band = bandOf(line, room, room >= ROOMY)

      return (
        <Box justifyContent="space-between" backgroundColor={BAND} paddingX={1}>
          <Text wrap="truncate-end">
            {band.spans.length === 0 && band.trail.length === 0 && band.control === 'none' && ' '}
            {textsOf(band.spans)}
          </Text>
          {(band.trail.length > 0 || band.control !== 'none') && (
            <Box gap={2}>
              {band.trail.length > 0 && <Text wrap="truncate-end">{textsOf(band.trail)}</Text>}
              {band.control !== 'none' && (
                <Button
                  key="size"
                  label={
                    band.control === 'full' ? (isCompact ? 'expand' : 'minimize') : isCompact ? '+' : '−'
                  }
                  hotkey="m"
                  plain
                  dimColor
                  onPress={async () => show($, (await read($, view)) === 'compact' ? 'full' : 'compact')}
                />
              )}
            </Box>
          )}
        </Box>
      )
    }

    return (
      <Box flexDirection="column" mono>
        {lines.map(line => drawLine(line, width))}
      </Box>
    )
  })
}
