// Pure helpers for the plugin's shared state. Claude Code reads a hooks
// module's state and `$` calls file by file: each file declares the atoms it
// reads or writes, with the same key and shape tag as every other file, and
// keeps its own calls that take `$`. Only values and pure functions are
// shared across files.
import type { EngineInterface, McpToolResult } from 'claude-code'

import type { FrictionRow, SolutionRow, StatusParts } from '../types'
import { plural } from './text'

type Connected = Awaited<ReturnType<EngineInterface['mcp']['connect']>>

const DAY_MS = 24 * 60 * 60 * 1000

// The server's key in the plugin's .mcp.json, and the connector a cloud
// session reaches the same server through.
export const SERVER_KEY = 'agex'
const CONNECTOR = 'claude.ai Quotient'

// Claude Code rejects a `$.mcp.call` it denied with a plain HooksError whose
// message alone says so, as `$.mcp.call(<server>, <tool>) refused: <reason>`.
// A missing tool or server reads `$.mcp.call: no connected MCP tool`. Should
// the wording change, a denial reads as a plain failure, never the reverse.
const DENIED = /\$\.mcp\.call\([^)]*\) refused: /
// What an error's text may echo from a failed request that the debug log must
// never hold: a sign-in token, sent as a bearer token or a bare JWT, and an
// email address, such as the operator's.
// An authorization header's whole value goes, whatever its scheme, including
// a Digest header's comma-separated parameters. A field
// whose name ends in token, secret, password, key or credential, such as
// `client_secret` or `"access_token"`, loses its value, quoted or not; a
// quoted value goes up to its closing quote, spaces and escaped quotes all.
const SECRET_NAME = String.raw`\b(\w*(?:token|secret|password|passwd|api[_-]?key|apikey|credentials?))`
/** An email address, in any script. */
export const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)+/u
const SECRETS: [RegExp, string][] = [
  [/\b((?:proxy-)?authorization)("?\s*[:=]\s*"?)(?:[^"\n,;}=]|=\s*"[^"]*"|=|,\s*\w+(?==))+/gi, '$1$2[redacted]'],
  [/\b(bearer|basic)\s+[^\s,;"'}]+/gi, '$1 [redacted]'],
  [new RegExp(String.raw`${SECRET_NAME}("?\s*[:=]\s*")(?:[^"\\]|\\.)*"`, 'gi'), '$1$2[redacted]"'],
  [new RegExp(String.raw`${SECRET_NAME}('?\s*[:=]\s*')(?:[^'\\]|\\.)*'`, 'gi'), "$1$2[redacted]'"],
  [new RegExp(String.raw`${SECRET_NAME}("?\s*[:=]\s*"?)[^\s,;"'&}]+`, 'gi'), '$1$2[redacted]'],
  [/\beyJ[\w-]*\.[\w-]+\.[\w-]*/g, '[redacted]'],
  [new RegExp(EMAIL.source, 'gu'), '[email]'],
]

/**
 * Tells a call Claude Code denied apart from any other failure.
 *
 * @param error - What `$.mcp.call` rejected with
 * @returns `denied` when Claude Code refused the call, else `failed`
 */
export function callFailure(error: unknown): 'denied' | 'failed' {
  return error instanceof Error && DENIED.test(error.message) ? 'denied' : 'failed'
}

/**
 * Reads a rejection as one line for the debug log, with any sign-in token or
 * email address in it replaced.
 *
 * @param error - Whatever was thrown
 * @returns The error's name and message, or the value as text
 */
export function errorText(error: unknown): string {
  try {
    const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error)
    return SECRETS.reduce((line, [pattern, replacement]) => line.replace(pattern, replacement), text.replace(/\s+/g, ' '))
  } catch {
    return 'an unreadable error'
  }
}

/**
 * The `source` a `list_my_frictions` call sends: `cloud` from a cloud session,
 * so Quotient leaves out the fixes that change the operator's own computer,
 * and none elsewhere, which Quotient reads as this machine.
 *
 * @param remote - The session's `CLAUDE_CODE_REMOTE`
 * @returns The arguments to add to the call
 */
export function sourceArgs(remote: string | undefined): { source?: 'cloud' } {
  return remote === 'true' ? { source: 'cloud' } : {}
}

/** One page of `list_my_frictions` with `format: "rows"`. */
export interface RowsPage {
  frictions: FrictionRow[]
  nextCursor: string | null
  /**
   * When the company's trial ends, as an ISO date; null when it isn't on one,
   * or when Quotient is older than the field.
   */
  trialEndsAt: string | null
}

/**
 * Picks the server to call from how connecting to the plugin's own went: that
 * server, or the Quotient connector where the session's host runs the
 * plugin's servers itself, as a cloud session does. Any other refusal, such
 * as a needed sign-in, picks none.
 *
 * @param connected - What `$.mcp.connect(SERVER_KEY)` resolved to
 * @returns The server's name as `$.mcp.call` takes it, or null
 */
export function serverFor(connected: Connected): string | null {
  if (connected.isConnected) return connected.server
  return connected.reason === 'unlisted' ? CONNECTOR : null
}

/**
 * Tells whether a parsed value is a list of solutions as `list_my_frictions`
 * returns them in its rows.
 *
 * @param value - The parsed field
 * @returns Whether every entry has the fields the pane draws
 */
function isSolutions(value: unknown): value is SolutionRow[] {
  return (
    Array.isArray(value) &&
    value.every(
      solution =>
        typeof solution === 'object' &&
        solution !== null &&
        typeof solution.id === 'string' &&
        typeof solution.found === 'string' &&
        typeof solution.isImplemented === 'boolean' &&
        [undefined, 'teammate', 'quotient'].includes(solution.provider) &&
        (solution.title === undefined || solution.title === null || typeof solution.title === 'string'),
    )
  )
}

/**
 * Tells whether a parsed value is a row's own fix: null, or its description
 * (null for a prompt only) and its day.
 *
 * @param value - The parsed field
 * @returns Whether the pane can draw it
 */
function isOwnFix(value: unknown): value is FrictionRow['ownFix'] {
  if (value === null) return true
  if (typeof value !== 'object') return false
  const { description, day } = value as Record<string, unknown>
  return (typeof description === 'string' || description === null) && typeof day === 'string'
}

/**
 * Tells whether a parsed value is a list of rows as `list_my_frictions`
 * returns them with `format: "rows"`.
 *
 * @param value - The parsed page's frictions
 * @returns Whether every entry has the fields the pane draws
 */
function isRows(value: unknown): value is FrictionRow[] {
  return (
    Array.isArray(value) &&
    value.every(
      row =>
        typeof row === 'object' &&
        row !== null &&
        ['id', 'title', 'symbol', 'severity', 'status', 'description', 'identified', 'frequency', 'impact'].every(
          field => typeof row[field] === 'string',
        ) &&
        typeof row.isFixable === 'boolean' &&
        [row.affectedSessionCount, row.reviewedSessionCount].every(
          count => count === null || (typeof count === 'number' && Number.isInteger(count) && count > 0),
        ) &&
        isSolutions(row.solutions) &&
        isOwnFix(row.ownFix),
    )
  )
}

/**
 * Reads one page of `list_my_frictions` with `format: "rows"` from its reply.
 *
 * @param result - The tool's reply
 * @returns The page's rows, the next page's cursor and the trial's end, or
 *   null when the tool failed or replied with anything else
 */
export function readPage(result: McpToolResult): RowsPage | null {
  const text = result.content.find(block => block.type === 'text')
  if (result.isError || text?.type !== 'text' || typeof text.text !== 'string') return null
  try {
    const parsed: unknown = JSON.parse(text.text)
    if (typeof parsed !== 'object' || parsed === null) return null
    const { frictions, nextCursor, trialEndsAt } = parsed as Record<string, unknown>
    if (!isRows(frictions) || (nextCursor !== null && typeof nextCursor !== 'string')) return null
    // Quotient before the field sends none, which reads as no trial.
    if (trialEndsAt === undefined || trialEndsAt === null) return { frictions, nextCursor, trialEndsAt: null }
    if (typeof trialEndsAt !== 'string' || Number.isNaN(Date.parse(trialEndsAt))) return null
    return { frictions, nextCursor, trialEndsAt }
  } catch {
    return null
  }
}

/**
 * Says how long a trial has left, counting calendar days in the operator's
 * own calendar, so a trial ending later today reads as ending today.
 *
 * @param trialEndsAt - When the trial ends, as an ISO date
 * @param now - The time to count from, in milliseconds
 * @returns Text such as "4 days left in trial" or "Trial ends today", or null
 *   once the trial has ended
 */
export function trialLabel(trialEndsAt: string, now: number): string | null {
  const end = new Date(trialEndsAt)
  if (end.getTime() <= now) return null
  const today = new Date(now)
  const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
  // Rounded, since a day that changes to or from daylight saving time is an
  // hour longer or shorter.
  const daysLeft = Math.round((startOfDay(end) - startOfDay(today)) / DAY_MS)
  return daysLeft === 0 ? 'Trial ends today' : `${plural(daysLeft, 'day')} left in trial`
}

// How Quotient starts every refusal once a company's trial has ended. An
// admin's refusal goes on to say to upgrade, ending with the Billing page's
// address; anyone else's names no address. The address is kept only on
// Quotient's own domain over https, or on this machine, where a local
// Quotient runs, so a reply can't put another site behind the pane's link.
const TRIAL_ENDED = "Your company's Quotient free trial has ended, so the plugin has stopped working."
const ADMIN_ENDING = 'Upgrade your plan to use it again:'
const BILLING_URL = /https?:\/\/\S+$/
const QUOTIENT_DOMAIN = 'getquotient.com'
const THIS_MACHINE = ['localhost', '127.0.0.1']

/** A company's ended trial, as a refusal tells it. */
export type TrialEnded = { isAdmin: boolean; billingUrl: string | null }

/**
 * Tells whether a link may stand behind the pane's Billing link.
 *
 * @param url - The link
 * @returns Whether it is the Billing page on Quotient's domain over https,
 *   or on this machine
 */
function isBillingPage(url: URL): boolean {
  if (url.pathname !== '/billing') return false
  if (THIS_MACHINE.includes(url.hostname)) return true
  const isQuotient = url.hostname === QUOTIENT_DOMAIN || url.hostname.endsWith(`.${QUOTIENT_DOMAIN}`)
  return url.protocol === 'https:' && isQuotient
}

/**
 * Tells a refusal for an ended trial apart from any other reply, whether it
 * was an admin's, and takes the Billing page's address from it when it holds
 * one the pane may link to. Nothing else of the refusal's text is kept.
 *
 * @param result - A Quotient tool's reply
 * @returns The ended trial, its address null when the refusal holds none the
 *   pane may link to; null for any other reply
 */
export function readTrialEnded(result: McpToolResult): TrialEnded | null {
  const text = result.content.find(block => block.type === 'text')
  if (!result.isError || text?.type !== 'text' || typeof text.text !== 'string') return null
  if (!text.text.startsWith(TRIAL_ENDED)) return null
  const isAdmin = text.text.slice(TRIAL_ENDED.length).trim().startsWith(ADMIN_ENDING)
  const found = isAdmin ? text.text.trim().match(BILLING_URL)?.[0] : undefined
  if (found === undefined || !URL.canParse(found)) return { isAdmin, billingUrl: null }
  const url = new URL(found)
  return { isAdmin, billingUrl: isBillingPage(url) ? url.href : null }
}

/**
 * The plugin's one status line: Claude Code keeps one per plugin, so an
 * ended trial shows over a running setup's progress, which shows over the
 * count of frictions with new teammate fixes, which shows over the reminder
 * to invite a teammate, which shows over the count of fixes implemented.
 * Claude Code puts "quotient:" in front of it, so no part names the plugin.
 *
 * @param parts - Each feature's part, null when it has none
 * @returns The line, or undefined to clear it
 */
export function statusLine(parts: StatusParts): string | undefined {
  return parts.trialEnded ?? parts.setup ?? parts.frictionsToFix ?? parts.inviteReminder ?? parts.fixes ?? undefined
}
