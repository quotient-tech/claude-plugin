---
name: quotient-capture
description: "Use at the end of a Managed Agents session, when your instructions say to run quotient-capture: review the session you're running in for agent friction and send what you find to Quotient, including a session that went cleanly. Runs unattended: it never asks a question and never stops the run."
metadata:
  version: 1
---

Review this session, the one you're running in, for agent friction, send what you find to Quotient in one call, and finish. Nobody is at the prompt.

## Rules for this run
- Never ask anyone a question, and never wait for an answer.
- Never stop or fail the session because of this skill. Whatever happens below, finish your run normally after it.
- Write at most one line of output, as the steps below say. Write no Insight, recap or other closing block, whatever your output style asks for.
- Never show the id of a friction, a run or a session.

## 1. Skip throwaway sessions
Skip this session when either of these is true:
- its first prompt starts with `/quotient:`
- its working folder is in a temporary folder: under `/tmp`, `/private/tmp` or `/var/folders`, or under the folder `TMPDIR` names when you know it

When you skip it, send nothing, write only `Quotient capture skipped this session.`, and finish.

## 2. Review this session
Read back through this session from its start, as far as you can still see it, and look for:
- errors from commands and tools
- refusals: a tool call that was denied, blocked or refused
- retries: a call or command run again after it failed
- interrupts: a turn the operator stopped
- operator corrections: the operator said the agent was wrong, or redirected it

Judge each one by the friction rules in `friction-rules.md` in this skill's folder: read that file now. It says what counts as a friction, and how to pick its category, impact and severity. Three of its rules work differently here:
- Judge only from what this session already shows. Read no files for this review, even where a rule says to read one.
- Skip its Wasted lines section: this run sends no `lines`.
- Under Severity, the Recurring rule never applies: this run reviews one session.

Signals that come from one problem are one friction. Report only what you saw happen in this session, and leave out this skill's own steps.

## 3. Send what you found
Call `submit_frictions` once, from Quotient's MCP server, with:
- `frictions`: one entry per friction, or an empty list when you found none
- `session`: `{ "source": "managed-agent" }`

Give each friction these fields:
- `origin`: `"review"`
- `title`: a few words naming the friction, for a list, such as `Lint fails in CI after passing on commit`. Say what goes wrong, not the fix
- `description`: the friction in 1-2 sentences: what went wrong, and what it held up
- `frequency`: `"1 session"`
- `affectedSessionCount`: `1`
- `reviewedSessionCount`: `1`
- `impact`: the kind of harm the friction did, as Impact in the friction rules says
- `severity`: the friction's overall priority, as Severity in the friction rules says
- `category`: the friction's category id, from the friction rules
- `tags`: tag keywords describing the friction

Leave out `sessionId`, `runId`, `repository`, `occurrences` and `lines`, and never send a cost. Quotient takes the session from the request itself.

## What teammates see
Every teammate reads the text you send to Quotient: each field but the ids and the repository. Describe the problem or the fix, never who or where it came from:
- Name a config, tooling or docs file, such as a CI workflow, a lint config or a git hook, by its path relative to its repo, or, outside a repo, from `~/`. Name a file in the Claude Code config folder by what it is, such as "the Claude Code user settings (`settings.json` in the config folder)", never by the config folder's path. Describe a file of the app's own code by what it does, never by its path or name. Name a setting, tool, skill or plugin by its name. Never write an absolute path, a home folder or a username.
- Refer to Claude Code's project folders, and the transcripts and auto-memories in them, in general terms, such as "this repo's auto-memory". Never write a project folder's name or its path.
- Describe the app's own code by what it does, such as "the billing API's request handler", never by its class, function, table or other names.
- Never write anyone's name, username, email or handle: not the operator's, not a teammate's, not anyone a session mentions.
- Never write a secret or a configured value: no token, key, password, connection string or `env` value. Name the setting instead.
- Never write an internal hostname, an IP address, a private URL, a chat channel, or a ticket's id or link.
- Never copy customer data, or quote a session: say in your own words what happened.
- Never write the id of a friction, a solution, a run, a session or a transcript.

If quotient refuses a call because its text holds one of these, rewrite that field and send it again. That isn't a tool error.

## 4. Finish
- If `submit_frictions` isn't available, Quotient's server may still be connecting: call it once more. If it still isn't available, write only `Quotient capture didn't finish.` and finish your run normally.
- If the reply refuses frictions because of their text, rewrite only those frictions and call `submit_frictions` once more with them and the same `session`. Quotient counts a session sent again once. This is the only resend, whatever What teammates see says: whatever its reply, don't send again.
- If a call returns any other error, or says the trial has ended, write only `Quotient capture didn't finish.` and finish your run normally. Don't explain it, retry it or look for the cause.
- Otherwise, write one line and finish: `Quotient capture found no friction.` when you sent none, or else `Quotient capture sent <n> of the <m> frictions it found.`, where <n> counts the frictions Quotient didn't refuse.
