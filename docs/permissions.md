# Permissions

How quotient's calls to Quotient go through your Claude Code permission settings, which ones may ask you or be denied, and what you see when they are. For the short version, see [If Claude Code denies quotient's calls](../README.md#if-claude-code-denies-quotients-calls) in the README.

## Which calls quotient makes

Some of quotient's work runs outside any skill: the `/quotient:list-fixes` pane, recording or dismissing a fix, dismissing a friction from the pane, the daily runs, the invite link after `/quotient:setup`'s summary, the token usage it sends, the status line's count of frictions with a fix to apply and the thank-yous teammates send you. Claude Code puts each of those calls to Quotient through your permission settings, like any tool call, and quotient approves none of them. Claude Code runs each call unless a rule in your settings or a hook asks or denies it.

## Background calls

Three kinds of call happen in the background, outside anything you do:

- the status line's count is read again every 15 minutes, after each answered turn and after `/quotient:list-fixes`, which calls `list_my_frictions`;
- new thank-yous are checked for after each prompt or command you type, which calls `list_thank_yous`, and once their toasts have shown, `mark_thank_yous_delivered` marks them delivered;
- the token usage is sent after each answered turn, which calls `record_usage`.

Claude Code lets these calls run unless something steps in: a deny rule in your settings, or a hook that asks or denies, such as another plugin's permission hook. The rules below decide the calls before any such hook sees them. To have them, the daily runs and the invite link below run without a hook asking or denying, add these rules to `~/.claude/settings.json`, merging them into any `permissions.allow` list you already have:

```json
{
  "permissions": {
    "allow": [
      "mcp__plugin_quotient_agex__list_my_frictions",
      "mcp__claude_ai_Quotient__list_my_frictions",
      "mcp__plugin_quotient_agex__list_thank_yous",
      "mcp__claude_ai_Quotient__list_thank_yous",
      "mcp__plugin_quotient_agex__record_usage",
      "mcp__claude_ai_Quotient__record_usage",
      "mcp__plugin_quotient_agex__claim_daily_run",
      "mcp__plugin_quotient_agex__complete_daily_run",
      "mcp__plugin_quotient_agex__get_invite_link",
      "mcp__claude_ai_Quotient__get_invite_link"
    ]
  }
}
```

The `plugin_quotient_agex` names are the plugin's own server and the `claude_ai_Quotient` names the claude.ai connector a cloud session uses. If you set up Quotient's server yourself under another name, use `mcp__<that name>__<tool>`. These rules let Claude, too, call the tool without asking: read your frictions or thank-yous, or send token usage to Quotient. Leaving out the `record_usage` rules doesn't stop the sends: to stop them, add the two `record_usage` names to `permissions.deny` instead. Don't add a rule for `mark_thank_yous_delivered`: a mark Claude made would use up your thank-yous without showing them to you. quotient marks a thank-you only after its toast has shown. If a hook or a deny rule stops the mark, quotient doesn't show that thank-you again on this machine, but Quotient still counts it as undelivered, so it shows again on another machine or after you reinstall. Don't add a rule for the whole server, such as `mcp__plugin_quotient_agex`: it would also let Claude send frictions, record and dismiss fixes, dismiss frictions and send thank-yous without asking you.

The daily runs make two calls of their own when an interactive local session starts: `claim_daily_run` asks Quotient whether a run is due, and `complete_daily_run` marks a claimed run failed when it can't start. Once this machine has claimed a run, quotient doesn't call `claim_daily_run` for that run again for 24 hours, even if the run then fails to start. A check that finds the run not due yet, or that Claude Code denies, is asked again at the next session's start, so without these rules you can still see a run's prompt more than once a day. The `claim_daily_run` and `complete_daily_run` rules in the block above let them start without asking. Cloud sessions start no daily runs, so these need no `claude_ai_Quotient` rules.

Once `/quotient:setup` shows its summary, quotient calls `get_invite_link` for your company's invite link and shows it under the summary. In an interactive session it also calls it when the session starts and every 15 minutes, to learn whether to remind you to invite a teammate. The call only reads the link, the company's name, its number of members, the Invite page's address and whether the reminder is due. The two `get_invite_link` rules above let it run without asking.

## Calls that send frictions

quotient's capture skill reviews the session it runs in and sends its frictions to Quotient with `submit_frictions`. In a session nobody is watching, such as a cloud session or a scheduled task, a call that would ask you is denied, and the frictions aren't sent. To let these calls run without asking, add these rules to the `permissions.allow` list of `~/.claude/settings.json`, or of a repo's `.claude/settings.json` to cover every session in that repo:

```json
{
  "permissions": {
    "allow": [
      "mcp__plugin_quotient_agex__submit_friction",
      "mcp__claude_ai_Quotient__submit_friction",
      "mcp__plugin_quotient_agex__submit_frictions",
      "mcp__claude_ai_Quotient__submit_frictions",
      "mcp__plugin_quotient_agex__report_client_error",
      "mcp__claude_ai_Quotient__report_client_error"
    ]
  }
}
```

These rules let Claude send frictions to Quotient without asking, in every session the settings cover, not only in a capture run. Your teammates read what it sends. `report_client_error` tells Quotient that a capture run failed. A rule for a tool Quotient's server doesn't offer yet does nothing until it does. A Managed Agents session doesn't read these settings: the permission policy in its agent definition decides its calls.

## Git commands for a fix from Quotient

In a Claude Code cloud session, `/quotient:fix-friction` puts a fix from Quotient that changes the repository on a new branch, so the change can be reviewed in a pull request. It runs these git commands, and quotient doesn't approve them for you:

- `git switch -c quotient-fix/<name>`, before the edit
- `git add` and `git commit` for the files the fix changed
- `git push -u origin quotient-fix/<name>`, only when you choose to open a pull request

Claude Code asks before each one, so in a session you're watching, approve them as they come. If a command is refused, the skill says which step didn't run, and if the branch couldn't be made it changes nothing. To have them run without asking, add these rules to the `permissions.allow` list of your settings:

```json
{
  "permissions": {
    "allow": [
      "Bash(git switch -c quotient-fix/*)",
      "Bash(git add *)",
      "Bash(git commit *)",
      "Bash(git push -u origin quotient-fix/*)"
    ]
  }
}
```

The `git add` and `git commit` rules let Claude stage and commit any files without asking, in any session, not only for a fix.

## When a call is denied

Your settings come first. An allow rule, ask rule or deny rule for one of these tools, a settings hook that asks or denies, plan mode, or a hook or policy your organization manages decides the call, and quotient doesn't change that. An ask rule asks you, as for any tool, and where nobody can answer, the call is denied. When a call is denied:

- the pane says Claude Code denied its call, and `/quotient:list-fixes` goes on to its skill, which can be denied too;
- recording or dismissing a fix says the call was denied;
- dismissing a friction from the pane says the call was denied, and the friction stays listed;
- the daily runs say they didn't start;
- setup's summary leaves out the invite;
- usage, the status line and thank-yous say nothing, since they run in the background.

Each denial, with Claude Code's reason, is in the debug log (`claude --debug`), on a line starting `quotient`. A deny rule for one of these tools in your settings removes the tool, which reads as Quotient not being reachable rather than as a denial.

On a Team or Enterprise account, Claude Code may say at the start of a session that quotient's `tool.check` hook was skipped because `cc-plugin-sec-default` runs first. That notice alone doesn't mean a call was denied. A denied call shows one of the messages above, except the background ones, which show nothing and leave their reason in the debug log.
