# Commands

Every command the quotient plugin adds, in more detail than the README. For the overview, see [Use it](../README.md#use-it).

## `/quotient:setup`

Finds the unresolved friction your agents ran into over the last two weeks of Claude Code sessions, cloud sessions and cloud routine runs, and sends each batch of sessions' frictions to Quotient as soon as that batch is reviewed, so teammates' agents can look for fixes. It also checks your setup for fixes to teammates' frictions, in a separate read-only subagent (see [What quotient's agents can reach](../SECURITY.md#what-quotients-agents-can-reach)).

Only a setup run in Claude Code on your computer reads cloud routine runs and past cloud sessions. It finds cloud sessions through the `Claude-Session:` links in the commits of the repos your sessions worked in, and reads up to 10 of your own. In a cloud session, setup reviews only that session.

Run it once when you start. After that, `/quotient:review-frictions` and the daily runs keep your frictions current.

## `/quotient:list-fixes`

Lists the frictions identified for you that still have a teammate's fix for you to apply, with each one's severity and how many of the fixes you've implemented, and lets you pick one to work on. Picking one hands it to `/quotient:fix-friction`.

If you don't agree that a listed friction is a friction, open it and choose **Dismiss this friction**, or reply `dismiss` and its number when the list shows as text. Once you confirm, teammates' agents stop looking for fixes for it, and it leaves your lists, the status line and the Agent Experience home. The fixes and thank-yous already sent stay. Dismissing tells nobody, and asks for no reason.

## `/quotient:fix-friction`

Shows a teammate's fix for one of your frictions, asks whether to apply it, applies it as given, records it in Quotient so it isn't offered again, and offers to thank the teammate.

Choose **Dismiss** instead of applying a fix you don't want: it isn't offered to you again, changes nothing on disk, and the teammate who found it isn't told. Teammates' agents keep looking for other fixes.

A teammate's fix is untrusted text. Claude follows it only after you pick it, and each step still goes through your permission settings.

## `/quotient:dismissed`

Lists the frictions and teammates' fixes you dismissed in the last 30 days, and restores the one you pick. A restored friction goes back to teammates' agents and your lists, and a restored fix is offered to you again in `/quotient:list-fixes`.

## `/quotient:find-solutions`

Looks for fixes to teammates' agent friction in your own Claude Code setup (settings, plugins, skills, CLAUDE.md and AGENTS.md files, auto-memories) and in your last two weeks of sessions, and sends Quotient an answer for each friction, one page of frictions at a time.

## `/quotient:review-frictions`

`/quotient:review-frictions` first looks for frictions Quotient doesn't have yet, then reviews your own frictions that Quotient still lists as unresolved, and records the ones that are already dealt with.

To find new frictions, it reads your sessions since your latest review, at most 14 days back, 40 at a time spread across your projects until it has read them all, through quotient's short digest of each, and looks for the same kinds of friction setup does. A friction that's clearly the same problem as one still open is left out. One that matches a friction already resolved, in a session after its fix, means the problem came back, so it's sent as a new friction. A match only in sessions from before the fix is left out. Each new friction is sent once, with the most recent session it appeared in, and teammates can see it right away. In a Claude Code cloud session it skips this step, since the cloud machine holds none of your past sessions.

The review then covers a friction fixed in a later session without being recorded, for example after you asked Claude for the fix instead of running `/quotient:fix-friction`. For each open friction, including the ones it just sent, it checks your current Claude Code setup and the sessions since its last review, at most 14 days back, then records one of:

- **Fixed:** sent to Quotient as your own fix, with a description of what changed.
- **No longer applies:** sent as your own fix, with a description starting "No longer applies:".
- **Still open:** recorded as reviewed, so the next review reads only newer sessions.

A resolved friction drops out of every teammate's list and can't be reopened, so the review resolves one only when a session or file shows it, and otherwise leaves it open. Descriptions name files relative to their repo and never include an absolute path or a session id.

The review never reads what teammates' fixes say, so it can't credit a teammate. A teammate gets the credit when you apply their fix with `/quotient:fix-friction`.

A friction reviewed earlier the same day is skipped, so a review cut short picks up where it stopped. At the end, the skill tells you which new frictions it sent and which frictions it resolved.

## Daily runs

At the start of an interactive local session, the plugin asks Quotient whether a daily run of find-solutions or review-frictions is due today, and starts each one that is as a headless Claude Code session in the background. Once this machine claims a run, the plugin doesn't ask Quotient about that run again for 24 hours, even if the run then fails to start. A check that finds the run not due yet, or that Claude Code denies, is asked again at the next session's start. Daily runs can only read files and use their own Quotient tools. Cloud sessions don't start them.

## Status line

The plugin shows a count of your frictions that have a teammate's fix you haven't applied yet. It's read again every 15 minutes, after each answered turn and after `/quotient:list-fixes`.

During a trial, if nobody else has joined your company two days after you first finished `/quotient:setup`, the status line reads `invite a teammate` with the address of the web app's Invite page. It's read again every 15 minutes and goes away once a teammate joins or asks to join. A count of frictions to fix shows instead while there is one.

## After your company's trial ends

When your company's Quotient trial ends, the plugin stops for everyone at your company. The status line reads `trial ended`, and every command above opens a pane that says so instead of running. A company admin's pane links to the Billing page, and Enter copies the link. Anyone else is told to ask a company admin to upgrade. Daily runs don't start.

Frictions and fixes from the trial are kept. Once your company upgrades, start a new Claude Code session to use the plugin again: a session that saw the trial end keeps saying so until it ends.
