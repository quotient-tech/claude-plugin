// Replies from a Quotient that offers its own fixes alongside teammates'.
// A fix from Quotient has `provider: "quotient"`, a `title`, and in `json` a
// `scope` and `quick`; Quotient lists its fixes after teammates'.
import type { FrictionRow } from '../../types'

const PROMPT_END = 'Constraints: change only what this repo needs; never widen permissions.'

/**
 * One of Quotient's fixes as `list_my_frictions` sends it in `json`.
 *
 * @param id - The fix's id
 * @param scope - Where its change goes
 * @param extra - Fields to override
 * @returns The fix
 */
export function quotientFix(id: string, scope: 'user' | 'repo' | 'team' | 'org', extra: Record<string, unknown> = {}) {
  return {
    id,
    provider: 'quotient',
    title: `Quotient's ${scope} fix`,
    description: `A vetted ${scope} change for this friction`,
    prompt: `Fit the ${scope} pattern to this friction. ${PROMPT_END}`,
    scope,
    quick: scope === 'repo',
    isOwn: false,
    foundAt: '2026-12-10T09:00:00.000Z',
    implementedAt: null,
    viewedAt: null,
    dismissedAt: null,
    ...extra,
  }
}

/** A teammate's fix as `list_my_frictions` sends it in `json`. */
export const TEAMMATE_FIX = {
  id: 's-teammate',
  provider: 'teammate',
  description: 'Run the linter from the repo root',
  prompt: 'Add a lint script to package.json that runs from the repo root',
  isOwn: false,
  foundAt: '2026-12-09T09:00:00.000Z',
  implementedAt: null,
  viewedAt: null,
  dismissedAt: null,
}

/**
 * A `json` page: a friction with a teammate's fix and Quotient's fixes of every
 * scope, a friction whose only fix is Quotient's, and one whose Quotient fix
 * the operator dismissed.
 */
export const JSON_PAGE = {
  frictions: [
    {
      id: 'fr-mixed',
      description: 'Lint runs from the wrong folder',
      dismissedAt: null,
      solutions: [
        TEAMMATE_FIX,
        quotientFix('s-q-user', 'user'),
        quotientFix('s-q-repo', 'repo'),
        quotientFix('s-q-team', 'team'),
        quotientFix('s-q-org', 'org'),
      ],
    },
    {
      id: 'fr-quotient-only',
      description: 'CLAUDE.md is too long to follow',
      dismissedAt: null,
      solutions: [quotientFix('s-q-only', 'repo')],
    },
    {
      id: 'fr-quotient-dismissed',
      description: 'Tests time out in the sandbox',
      dismissedAt: null,
      solutions: [quotientFix('s-q-dismissed', 'repo', { dismissedAt: '2026-12-11T09:00:00.000Z' })],
    },
  ],
  nextCursor: null,
}

/**
 * A page as a Quotient from before fix providers sends it: no `provider`, and
 * none of the fields only Quotient's fixes have.
 *
 * @param page - A `json` or `rows` page
 * @returns The page without those fields
 */
export function withoutProviders<T extends { frictions: { solutions: object[] }[] }>(page: T): T {
  return {
    ...page,
    frictions: page.frictions.map(friction => ({
      ...friction,
      solutions: friction.solutions.map(solution => {
        const { provider: _provider, title: _title, scope: _scope, quick: _quick, ...rest } = solution as Record<string, unknown>
        return rest
      }),
    })),
  }
}

/**
 * One row as `list_my_frictions` sends it in `rows`.
 *
 * @param id - The friction's id
 * @param extra - Fields to override
 * @returns The row
 */
function row(id: string, extra: Partial<FrictionRow>): FrictionRow {
  return {
    id,
    title: id,
    symbol: '●',
    severity: 'High',
    status: '1 fix',
    description: `Friction ${id}`,
    identified: '2026-12-08',
    frequency: 'Daily',
    impact: 'TIME',
    affectedSessionCount: null,
    reviewedSessionCount: null,
    isFixable: true,
    solutions: [],
    ownFix: null,
    ...extra,
  }
}

/** A `rows` page: a friction with a teammate's and Quotient's fixes, and one with Quotient's only. */
export const ROWS_PAGE = {
  frictions: [
    row('fr-mixed', {
      title: 'Lint runs from the wrong folder',
      status: '2 fixes, 1 from Quotient',
      solutions: [
        { id: 's-teammate', provider: 'teammate', description: 'Run the linter from the repo root', found: '2026-12-09', isImplemented: false },
        {
          id: 's-q-repo',
          provider: 'quotient',
          title: "Quotient's repo fix",
          description: 'A vetted repo change for this friction',
          found: '2026-12-10',
          isImplemented: false,
        },
      ],
    }),
    row('fr-quotient-only', {
      title: 'CLAUDE.md is too long to follow',
      status: '1 fix from Quotient',
      solutions: [
        {
          id: 's-q-only',
          provider: 'quotient',
          title: 'Trim CLAUDE.md',
          description: 'Move rules that a check can enforce out of CLAUDE.md',
          found: '2026-12-10',
          isImplemented: false,
        },
      ],
    }),
  ],
  nextCursor: null,
  trialEndsAt: null,
}
