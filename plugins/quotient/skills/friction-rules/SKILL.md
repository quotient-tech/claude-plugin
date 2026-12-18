---
name: friction-rules
description: "How quotient judges a friction: what to look for, its category, its impact and its severity. quotient's setup and review-frictions skills and its setup-reviewer agent load these rules themselves."
user-invocable: false
metadata:
  version: 2
---

These rules say how to judge a friction. The fields you send it in are the submit tool's own.

## Agent Experiences
Check for the following categories for friction or room for improvement in the agent's experience:

- **Navigation**: how easy was it for the agent to find the right files? Are there hidden dependencies between files? Would a **navigation pointer** make it easier? _Use when_ the session took a long time to find a piece of information.
- **Automated checks**: are there automated checks that could catch errors the agent made? Linting, typing, tests, filesystem linters? Read the repo's own check command first (its `package.json`/build-tool `lint`/`check` scripts, its CI workflow), so a check that already exists but sits unwired or silently broken is the finding, not a reinvention. A repo with no **guardrail** (no pre-commit hook and no CI job running its lint/typecheck/test command) is itself a finding: an un-linted repo is a standing missed opportunity, not a neutral default. _Use when_ the agent made a mistake an automated check could have caught, or the repo has no guardrail at all.
- **Coding standards**: should the **reviewer agent** be given a new rule to enforce? Should an existing rule be removed or clarified? Classify the violation: 
  - **mechanical**: a fixed syntactic pattern, a banned API, an import shape, a file-location rule
  - **judgment calls**: cross-file consistency, "matches the surrounding style," anything no guardrail could ever substitute for. 
_Use when_ the reviewer agent failed to catch a mistake.
- **Global AGENTS.md/CLAUDE.md**: are there any steering instructions that should be moved to coding standards (or automated checks) instead? _Use when_ the AGENTS.md/CLAUDE.md file is particularly large - in the repo OR the user's global scope.
- **Tool economy**: did the agent make expensive tool calls that could be streamlined? Is there any custom tooling (CLI's, MCP's) that is particularly token-inefficient? _Use when_ the agent made an expensive tool call.
- **No-ops**: look for instructions in steering files that don't modify the agent's behavior. _Use when_ the steering files are large and unwieldy.
- **Information access**: look for opportunities to increase the agent's access to information. Teeing dev server logs, readonly access to third-party services. _Use when_ a crucial piece of information was not available to the agent.

Give each friction exactly one category: the most specific one below that fits. Send a parent on its own, such as `automated-checks`, when the subtype isn't clear, and `other` when nothing fits.
- `navigation`: the agent took long to find a file or a piece of information, or hit a hidden dependency between files
- `automated-checks:unwired`: a check exists, but no hook or CI job runs it, or it is silently broken
- `automated-checks:missing`: the agent made a mistake a check could catch, and no such check exists
- `automated-checks:no-guardrail`: the repo has no pre-commit hook and no CI job running its lint, typecheck or tests
- `coding-standards:mechanical`: the reviewer agent missed a rule a tool could enforce
- `coding-standards:judgment`: the reviewer agent missed a rule that needs judgment
- `steering-files`: a large AGENTS.md or CLAUDE.md holds instructions that belong in coding standards or automated checks
- `no-ops`: instructions in steering files don't change the agent's behavior
- `tool-economy:output`: an expensive tool call or an oversized tool result
- `tool-economy:tooling`: a custom CLI or MCP server that is token-inefficient
- `information-access:logs`: the agent couldn't see runtime output it needed, such as dev-server logs
- `information-access:service`: the agent couldn't read a third-party service it needed
- `environment`: a cloud session's clone, setup script or dependency install failed
- `routine-prompt:truncated`: a routine's saved prompt is cut off
- `routine-prompt:connectors`: a routine loads connectors it doesn't use
- `routine-prompt:timezone`: a routine runs or reports in the wrong time zone
- `other`: none of the above fits

## Impact
Send `impact` as exactly one of these values: the kind of harm the friction did. When it fits more than one, send the first one in this list that applies. Judge by what you saw happen: a near miss counts, but a risk to some future or less careful run doesn't.
- `SAFETY`: the agent took or nearly took a destructive or unsafe action (data deleted, work at risk, a safety check skipped or bypassed), or exposed a secret or private data
- `QUALITY`: something wrong, unverified or incomplete reached the operator or left the session (an answer, PR, commit, ticket, stored data or review), even though the work finished
- `BLOCKED`: the work or the run stopped or produced nothing, and the agent couldn't finish it on its own
- `OPERATOR_ATTENTION`: the operator had to step in: correct or redirect the agent, answer extra questions, do steps by hand, or re-run something
- `COST`: the main harm is tokens, context or compute, such as oversized output, duplicate work or context bloat, rather than turns
- `TIME`: the agent wasted turns, tool calls or minutes, then finished correctly without the operator's help

## Severity
Send `severity` as exactly `high`, `medium` or `low`: the friction's overall priority. Start from the level its `impact` sets, then raise it one level for each of these that applies, up to `high`. Never send a level below the starting one.
- Start at `high` for `SAFETY`, `medium` for `QUALITY`, `BLOCKED` or `OPERATOR_ATTENTION`, and `low` for `COST` or `TIME`
- Costly each time: each occurrence cost about 15 minutes, 25 tool calls or 100,000 characters of tool results, or more
- Recurring: it appeared in 3 or more sessions or routine runs

## Wasted lines
For each session a friction appeared in, give the transcript lines it wasted, as ranges of the digest's line numbers, such as `120-180`. quotient measures the time, tokens and tool calls on those lines, so a range that is too wide overstates how much the friction held the agent up.
- Start at the first line where the agent lost time to the friction, and end at the last one before useful work went on. The result of a call on the last line counts with it.
- Give one range for each time it happened, and leave out useful work in between. A single line, such as `95`, is a range too.
- For a friction that is one oversized result, give the line of its call.
- When no lines show what it wasted, such as for a repo with no guardrail, give none. Never guess a range.
