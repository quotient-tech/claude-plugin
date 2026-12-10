// Teammates read every field quotient's skills send to Quotient but the ids.
// The skills tell the agent what to keep out; these pure rules find what can
// be found reliably, a home or config folder's path, an email address or a secret's
// well-known shape, so guard.ts can refuse the call and the agent rewrites it.
// Names, internal hosts and customer data have no reliable shape: only the
// skills' rules keep those out.
import { projectFolder } from './sandbox'
import { EMAIL } from './state'

/** What a field was found to hold, as the refusal names it. */
export type PrivateKind =
  | 'an absolute path in a home folder'
  | "the Claude Code config folder's path"
  | "a Claude Code project folder's name"
  | 'an email address'
  | 'a secret'

// Fields that hold ids or a deliberate `owner/name`, never prose teammates read.
const UNCHECKED = new Set(['frictionId', 'sessionId', 'runId', 'repository'])
// A home folder's path on macOS, Linux or Windows, with the folder's name.
const HOME_PATH = /(?:^|[^\w.~-])\/(?:Users|home)\/[^\s/\\'"`]+|\b[A-Za-z]:\\Users\\[^\s\\'"`]+/
// A Claude Code project folder is named after its absolute path, so its name
// spells out the username and layout: one named under `.claude/projects/`,
// or a home folder's path in that dashed form, such as `-Users-jane-app`.
const PROJECT_FOLDER = /\.claude\/projects\/[\w-]|(?:^|[^\w-])-(?:Users|home)-[A-Za-z0-9]/
// Starts only at a token boundary, so a long run with no `@` is scanned once
// rather than from every position in it.
const ADDRESS = new RegExp(String.raw`(?<![\p{L}\p{N}._%+-])${EMAIL.source}`, 'gu')
// A version pin, such as `pkg@1.0.0.beta`, `checkout@v4.1.1` or
// `tool@1.2.3-beta.alpha`: the whole domain is a dotted version, with an
// optional prerelease and one trailing word. Addresses such as `li@163.com`
// and `jane@1.2.example.com` don't have that shape.
const VERSION_PIN = new RegExp(String.raw`@v?\d+(\.\d+)+(-[\p{L}\p{N}.-]+)?(\.\p{L}[\p{L}\p{N}]*)?$`, 'u')
// An address's domain has a label of letters alone, such as `.com`, wherever
// the match ends; a numeric version pin's, such as `typescript@5.6.2` or
// `checkout@v4.1.1`, doesn't, and `VERSION_PIN` covers one that does.
const EMAIL_DOMAIN = /@[^@\s]*\.\p{L}{2,}(?!\p{L})/u
const SECRETS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bxox[abpr]-[A-Za-z0-9-]{10,}/,
  /\bsk-[A-Za-z0-9_-]{20,}/,
]

/**
 * Tells whether a text names a folder, as a path that starts there, after
 * any slashes as in `file:///root`, not one that merely contains its name,
 * like `src/root/`.
 *
 * @param text - The field's text
 * @param path - The folder, such as the session's home folder
 * @returns Whether the text holds it, followed by a path or nothing
 */
function namesFolder(text: string, path: string): boolean {
  const folder = path.replace(/\/+$/, '')
  if (folder === '') return false
  const escaped = folder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // Sentence punctuation after the folder still ends it, unless more of a
  // name follows, as in `/cfg.d`.
  return new RegExp(`(?:^|[^\\w.~/-])/*${escaped}(?=/|$|[\\s'"\`]|[.,;:!?)\\]](?:$|[\\s'"\`]))`).test(text)
}

/**
 * Tells whether a text names a project folder of the session's own home
 * folder, as Claude Code spells it: `/srv/op-home` as `-srv-op-home`.
 *
 * @param text - The field's text
 * @param home - The session's home folder
 * @returns Whether the text holds that name, alone or starting a longer one
 */
function namesHomeProject(text: string, home: string): boolean {
  const folder = projectFolder(home.replace(/\/+$/, ''))
  if (folder === '') return false
  return new RegExp(`(?:^|[^\\w-])${folder}(?=-|$|[^\\w-])`).test(text)
}

/**
 * Tells whether a text holds an email address, leaving out a git host's SSH
 * user and version pins.
 *
 * @param text - The field's text
 * @returns Whether it holds one
 */
function holdsEmail(text: string): boolean {
  for (const match of text.matchAll(ADDRESS)) {
    const [address] = match
    // A git host's SSH user, as in `git@github.com:owner/app.git` or
    // `ssh://git@github.com/owner/app.git`, names no one; a `git@` address
    // outside a remote is a mailbox.
    const isSshRemote =
      address.startsWith('git@') &&
      (text[match.index + address.length] === ':' || text.slice(0, match.index).endsWith('ssh://'))
    if (!isSshRemote && !VERSION_PIN.test(address) && EMAIL_DOMAIN.test(address)) return true
  }
  return false
}

/**
 * Names what private text a field holds, if any.
 *
 * @param text - The field's text
 * @param home - The session's home folder
 * @param configs - The session's Claude Code config folder, as configured and where it really is, when it's set apart from the home folder's
 * @returns What it holds, or null
 */
function kindOf(text: string, home: string, configs: readonly string[]): PrivateKind | null {
  if (PROJECT_FOLDER.test(text) || namesHomeProject(text, home)) return "a Claude Code project folder's name"
  if (HOME_PATH.test(text) || namesFolder(text, home)) return 'an absolute path in a home folder'
  if (configs.some(config => namesFolder(text, config))) return "the Claude Code config folder's path"
  if (SECRETS.some(pattern => pattern.test(text))) return 'a secret'
  if (holdsEmail(text)) return 'an email address'
  return null
}

/**
 * Names the first field of an outgoing Quotient call whose text teammates
 * mustn't see, and what it holds. Checks each string field, each string in
 * an array field, such as `tags`, and each field of an object in an array,
 * such as the `answers` sent together, named like `answers[1].description`;
 * never the ids or `repository`.
 *
 * @param input - The call's input
 * @param home - The session's home folder
 * @param configs - The session's Claude Code config folder, as configured and where it really is, when it's set apart from the home folder's
 * @returns The field and what it holds, without the text itself, or null when every field is clean
 */
export function privateText(
  input: Record<string, unknown>,
  home: string,
  configs: readonly string[] = [],
): { field: string; kind: PrivateKind } | null {
  for (const [field, value] of Object.entries(input)) {
    if (UNCHECKED.has(field)) continue
    const items = Array.isArray(value) ? value : [value]
    for (const [index, item] of items.entries()) {
      if (typeof item === 'string') {
        const kind = kindOf(item, home, configs)
        if (kind !== null) return { field, kind }
      } else if (Array.isArray(value) && typeof item === 'object' && item !== null) {
        const found = privateText(item as Record<string, unknown>, home, configs)
        if (found !== null) return { field: `${field}[${index}].${found.field}`, kind: found.kind }
      }
    }
  }
  return null
}
