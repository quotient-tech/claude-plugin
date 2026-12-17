// Quotient's daily runs: at the start of an interactive local session, claims
// each kind of daily run from Quotient's server, which decides whether one is
// due today, and starts each claimed run as a headless Claude Code session
// that outlives this one. Cloud sessions claim nothing. Each claim may ask
// the operator for permission, so a kind this machine claimed in the last day
// isn't claimed again until the server would call it due.
import type { EngineInterface, Hook, McpToolResult, Register } from 'claude-code'

import { isSkippedProject } from './sandbox'
import { CONFIG_FOLDER, projectFolders, transcriptFindArgs } from './sessions'
import { callFailure, errorText, SERVER_KEY, serverFor } from './state'
import { DENIED_HELP } from './text'

type Api = Parameters<Hook<'session.start'>>[0]
export type Kind = (typeof KINDS)[number]

export const KINDS = ['find-solutions', 'review-frictions'] as const
// How long the session's start waits for the claims. Claude Code decides a
// call's permission as it's sent, so a claim still in flight after this
// finishes on its own; the wait counts toward the hook's 10-second budget.
const CLAIM_WAIT_MS = 3_000
// How long after a claim Quotient's server calls that kind due again. The
// time kept is when this machine read the reply, after the server's own claim
// time, so waiting this long never sends a claim the server would refuse.
const CLAIM_EVERY_MS = 24 * 60 * 60 * 1000
// Where the plugin's store keeps, for each kind, when this machine last
// claimed a due run, in epoch milliseconds.
export const CLAIMED_KEY = 'dailyRunsClaimed'
// The only Quotient tools each run may call. A run reads teammates' text,
// which is untrusted, so it gets no Bash, Write or Edit either: --tools
// removes them, and guard.ts denies any other tool the operator's own allow
// rules would let through, and any read outside what the run needs.
export const TOOLS: Record<Kind, string[]> = {
  'find-solutions': ['list_teammate_frictions', 'submit_solutions', 'submit_solution', 'complete_daily_run'],
  'review-frictions': ['list_my_frictions', 'submit_friction', 'submit_review', 'record_reviewed_sessions', 'complete_daily_run'],
}
// The tools quotient's hooks register that each run may call, by full name.
export const OWN_TOOLS: Record<Kind, string[]> = {
  'find-solutions': [],
  'review-frictions': ['mcp__quotient__review_sessions', 'mcp__quotient__review_digest'],
}
// How far back find-solutions searches the operator's sessions.
const RECENT_DAYS = 14
// A child of the mod dies with the session, so the run starts under nohup.
// The folder is $1 and the run's command follows it, so nothing the server
// sends is ever read as shell. Exits non-zero when claude can't be found or
// the folder can't be used; a failure after the start shows no exit code.
const LAUNCH =
  'command -v "$2" >/dev/null || exit 127; mkdir -p "$1" && cd "$1" || exit 1; shift; nohup "$@" </dev/null >/dev/null 2>&1 &'
// Settings that outrank the operator's own for this run only.
const DEFAULT_OUTPUT_STYLE = JSON.stringify({ outputStyle: 'default' })
const DENIED = `Quotient's daily runs didn't start: Claude Code denied the call to Quotient. Why: ${DENIED_HELP}`
const SIGN_IN =
  "Quotient's daily runs didn't start: you're not signed in to Quotient. To sign in, run `/mcp`, select `plugin:quotient:agex`, and sign in."

/**
 * Reads the run id from a `claim_daily_run` reply.
 *
 * @param result - The tool's reply
 * @returns The run id when the run is due, or null when it isn't due or the
 *   reply is anything else
 */
function claimedRunId(result: McpToolResult): string | null {
  const text = result.content.find(block => block.type === 'text')
  if (result.isError || text?.type !== 'text' || typeof text.text !== 'string') return null
  try {
    const parsed: unknown = JSON.parse(text.text)
    if (typeof parsed !== 'object' || parsed === null) return null
    const { due, runId } = parsed as Record<string, unknown>
    return due === true && typeof runId === 'string' && runId !== '' ? runId : null
  } catch {
    return null
  }
}

/**
 * Reads each kind's claim time from what the plugin's store holds.
 *
 * @param stored - The value stored under {@link CLAIMED_KEY}
 * @returns Each kind's last claim time in epoch milliseconds; a kind never
 *   claimed here, or a store holding anything else, has none
 */
function claimTimes(stored: unknown): Partial<Record<Kind, number>> {
  if (typeof stored !== 'object' || stored === null) return {}
  const times: Partial<Record<Kind, number>> = {}
  for (const kind of KINDS) {
    const time = (stored as Record<string, unknown>)[kind]
    if (typeof time === 'number' && Number.isFinite(time)) times[kind] = time
  }
  return times
}

/**
 * Keeps when this machine claimed a due run of one kind, merged into the times
 * stored now, so a write for the other kind is never lost.
 *
 * @param $ - The engine
 * @param kind - Which daily run was claimed
 * @param time - When the claim's reply was read, in epoch milliseconds
 */
async function keepClaimTime($: EngineInterface, kind: Kind, time: number): Promise<void> {
  try {
    // A failed read skips this save: writing over times it couldn't read
    // would lose the other kind's.
    const stored = claimTimes(await $.store.get(CLAIMED_KEY))
    await $.store.set(CLAIMED_KEY, { ...stored, [kind]: time })
  } catch (error) {
    $.ui.log(`quotient daily: keeping the claim time failed: ${errorText(error)}`, { to: 'debug' })
  }
}

/**
 * Names the plugin folder a daily run must load so it runs the same quotient
 * as this session. Claude Code keeps installed plugins in its plugin cache; a
 * folder anywhere else was loaded for this session only, as `--plugin-dir`
 * does, and a run started without it would load the installed plugin instead.
 *
 * @param root - quotient's own folder, absolute, as the engine gives it
 * @param config - The Claude Code config folder
 * @returns The folder to pass on, or null when quotient is the installed plugin
 */
export function sideLoadedRoot(root: string, config: string): string | null {
  return root.startsWith(`${config.replace(/\/+$/, '')}/plugins/cache/`) ? null : root
}

/**
 * Builds the argument list that starts one daily run in its folder.
 *
 * @param folder - Where the run starts
 * @param server - The server the tools come from, as `$.mcp.call` takes it
 * @param kind - Which daily run
 * @param runId - The claimed run's id
 * @param projects - The project folders the prompt names after the run id
 * @param config - The Claude Code config folder the prompt names on its own line
 * @param pluginDir - The plugin folder the run loads with `--plugin-dir`, or
 *   null to load the installed plugin
 * @returns The argument list for `$.process.run`
 */
export function launchArgs(
  folder: string,
  server: string,
  kind: Kind,
  runId: string,
  projects: readonly string[],
  config: string,
  pluginDir: string | null,
): string[] {
  // Claude Code names a server's tools mcp__<server>__<tool>, with each
  // character other than a letter, digit, _ or - in the server's name as _.
  const prefix = `mcp__${server.replace(/[^A-Za-z0-9_-]/g, '_')}__`
  const named = [`/quotient:${kind} daily ${runId}`, ...projects].join(' ')
  return [
    'sh',
    '-c',
    LAUNCH,
    'sh',
    folder,
    'claude',
    '-p',
    `${named}\n\n${CONFIG_FOLDER} \`${config}\``,
    '--tools',
    'Read',
    'Grep',
    'Glob',
    // Nobody reads a daily run's replies, so an output style's extra blocks,
    // such as the explanatory style's Insights, only cost tokens.
    '--settings',
    DEFAULT_OUTPUT_STYLE,
    '--permission-mode',
    'dontAsk',
    '--allowedTools',
    'Read',
    'Grep',
    'Glob',
    ...TOOLS[kind].map(tool => prefix + tool),
    ...OWN_TOOLS[kind],
    ...(pluginDir === null ? [] : ['--plugin-dir', pluginDir]),
  ]
}

/**
 * Names the project folders holding a session from the last
 * {@link RECENT_DAYS} days, leaving out the ones every review skips. A run's
 * Glob lists files oldest first and stops at 100, so on a busy machine it
 * can't find these itself.
 *
 * @param $ - The engine
 * @param config - The operator's Claude Code config folder
 * @param home - The operator's home folder
 * @param runs - The daily runs' own folder
 * @returns The folders' names under `projects/`, sorted, or none when they can't be listed
 */
async function recentProjects($: Api, config: string, home: string, runs: string): Promise<string[]> {
  const dirs = { config, home, runs }
  try {
    const found = await $.process.run(transcriptFindArgs(`${config}/projects`, { days: RECENT_DAYS }), { timeoutMs: 30_000 })
    // A non-zero exit or output cut off short means the list may be missing folders.
    const isComplete = found.exitCode === 0 && !found.isStdoutTruncated
    return isComplete ? projectFolders(found.stdout.split('\n'), name => isSkippedProject(name, dirs)) : []
  } catch {
    return []
  }
}

/**
 * Starts one claimed run, or completes it as failed when it can't start.
 *
 * @param $ - The engine
 * @param folder - Where the run starts
 * @param server - The server the run was claimed on
 * @param kind - Which daily run
 * @param runId - The claimed run's id
 * @param home - The operator's home folder
 * @param pluginDir - The plugin folder the run loads, or null for the installed plugin
 * @returns Whether the run started
 */
async function startRun(
  $: Api,
  folder: string,
  server: string,
  kind: Kind,
  runId: string,
  home: string,
  config: string,
  pluginDir: string | null,
): Promise<boolean> {
  try {
    const projects = kind === 'find-solutions' ? await recentProjects($, config, home, folder) : []
    // Marks the run's session as a background run, so its requests aren't
    // counted as the operator's own, and names its kind, so guard.ts holds
    // it to that kind's tools and reads.
    const launched = await $.process.run(launchArgs(folder, server, kind, runId, projects, config, pluginDir), {
      env: { QUOTIENT_DAILY_RUN: '1', QUOTIENT_DAILY_RUN_KIND: kind },
    })
    if (launched.exitCode === 0) return true
  } catch {
    // Completed as failed below, like a non-zero exit.
  }
  try {
    await $.mcp.call(server, 'complete_daily_run', { runId, outcome: 'failed' })
  } catch (error) {
    // The claim's lease runs out instead, and the next claim resumes the run.
    $.ui.log(`quotient daily: complete_daily_run ${callFailure(error)}: ${errorText(error)}`, { to: 'debug' })
  }
  return false
}

/**
 * Claims each kind of daily run this machine hasn't claimed in the last
 * {@link CLAIM_EVERY_MS}, and starts the ones that are due, unless the
 * operator isn't signed in, in which case it says how to sign in. One kind's
 * failure leaves the other kind's run alone. When Claude Code denied a claim
 * and no run started, one line says so.
 *
 * A reply that the run isn't due is kept nowhere: it doesn't say when the run
 * will be, so the next session claims again. A run whose claim this machine
 * won isn't claimed again for a day, even when its session ends before
 * completing it, which the server would otherwise resume after its lease.
 *
 * @param $ - The engine
 */
async function claimRuns($: Api): Promise<void> {
  const home = await $.env.get('HOME')
  if (home === undefined) return
  // A store that can't be read claims every kind, as on a new machine.
  const claimedAt = claimTimes(await $.store.get(CLAIMED_KEY).catch(() => null))
  const now = await $.clock.now()
  const kinds = KINDS.filter(kind => {
    const last = claimedAt[kind]
    // A time ahead of now means the clock moved back, so it's claimed again.
    return last === undefined || last > now || now - last >= CLAIM_EVERY_MS
  })
  if (kinds.length === 0) return
  const folder = `${(await $.env.get('XDG_DATA_HOME')) || `${home}/.local/share`}/quotient`

  const connected = await $.mcp.connect(SERVER_KEY)
  if (!connected.isConnected && connected.reason === 'auth') {
    $.ui.log(SIGN_IN)
    return
  }
  const server = serverFor(connected)
  if (server === null) return
  const config = (await $.env.get('CLAUDE_CONFIG_DIR')) || `${home}/.claude`
  const pluginDir = sideLoadedRoot($.plugin.root, config)

  // Both claims go out at once, so both are sent while the session's start
  // still waits, and each run starts as soon as its own claim returns, so a
  // slow claim never holds up the other kind's run.
  let isDenied = false
  // Each kind's claim time is kept as soon as its claim returns, since the
  // other kind's claim may wait on a permission prompt the operator never
  // answers. The writes run one after another so neither overwrites the other.
  let keeping = Promise.resolve()
  const claims = await Promise.all(
    kinds.map(async kind => {
      let runId: string | null
      try {
        runId = claimedRunId(await $.mcp.call(server, 'claim_daily_run', { kind, source: 'local' }))
      } catch (error) {
        // The server decides again at the next session's start.
        const failure = callFailure(error)
        $.ui.log(`quotient daily: claim_daily_run ${failure}: ${errorText(error)}`, { to: 'debug' })
        if (failure === 'denied') isDenied = true
        return { kind, isStarted: false }
      }
      if (runId !== null) {
        const time = await $.clock.now()
        keeping = keeping.then(() => keepClaimTime($, kind, time))
        await keeping
      }
      return { kind, isStarted: runId !== null && (await startRun($, folder, server, kind, runId, home, config, pluginDir)) }
    }),
  )
  const started: Kind[] = claims.filter(claim => claim.isStarted).map(claim => claim.kind)
  if (started.length > 0) {
    const runs = started.length === 1 ? 'run' : 'runs'
    $.ui.log(`Quotient started today's ${started.join(' and ')} ${runs} in the background.`)
  } else if (isDenied) {
    $.ui.log(DENIED)
  }
}

/**
 * Claims and starts the daily runs when an interactive local session starts.
 *
 * @param on - Adds the module's hooks
 */
export const registerDaily: Register = on => {
  // A daily run is itself a headless session, and must not start another.
  on('session.start', { isInteractive: true }, async ($, e, next) => {
    const started = await next(e)
    if ((await $.env.get('CLAUDE_CODE_REMOTE')) === 'true') return started
    // Claude Code asks quotient's tool.check about its own calls only while
    // one of its hooks is running, so the claims are sent before this
    // returns. It holds the first prompt for at most CLAIM_WAIT_MS.
    await Promise.race([claimRuns($).catch(() => {}), $.clock.sleep(CLAIM_WAIT_MS)])
    return started
  }).catch(($, e, next) => next(e))
}
