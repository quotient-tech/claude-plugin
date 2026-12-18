// Static checks on the quotient-capture skill. It runs where quotient's plugin
// and hooks don't, such as a Managed Agents session, so it carries the parts of
// the friction rules it uses and can't rely on a hook to catch what it sends.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { readFrontmatter } from "./helpers/frontmatter.ts";

const ROOT = join(import.meta.dirname, "..");
const SKILL_DIR = join(ROOT, "skills/quotient-capture");
const RULES_SOURCE = join(ROOT, "plugins/quotient/skills/friction-rules/SKILL.md");


/**
 * Reads one section of a Markdown body, from its heading up to the next one.
 * @param body - The Markdown body.
 * @param heading - The section's whole heading line.
 * @returns The section, heading included.
 * @throws AssertionError when the body has no such heading.
 */
function section(body: string, heading: string): string {
  const start = body.indexOf(`\n${heading}\n`);
  assert.ok(start >= 0, `no ${heading}`);
  const end = body.indexOf("\n## ", start + 1);
  return body.slice(start + 1, end < 0 ? undefined : end).trimEnd();
}

const { data, body } = readFrontmatter(join(SKILL_DIR, "SKILL.md"));
const rules = readFileSync(RULES_SOURCE, "utf8");
const { body: rulesBody } = readFrontmatter(RULES_SOURCE);

// The skill reviews one session from what it already shows, so it carries only
// the category list, Impact and Severity, less the rule about recurring across
// sessions. Each must match the plugin's rules, so a rule change reaches it.
test("it carries the friction rules it uses word for word, with their version", () => {
  const version = /^  version: (\d+)$/m.exec(rules)?.[1];
  assert.ok(version, "the friction rules have no version");
  assert.ok(readFileSync(join(SKILL_DIR, "SKILL.md"), "utf8").includes(`\n  friction-rules-version: ${version}\n`));
  const agentExperiences = section(rulesBody, "## Agent Experiences");
  const categories = agentExperiences.slice(agentExperiences.indexOf("Give each friction exactly one category"));
  assert.ok(categories.startsWith("Give each friction"), "no category list");
  assert.ok(body.includes(categories), "the category list differs from the friction rules");
  assert.ok(body.includes(section(rulesBody, "## Impact")), "Impact differs from the friction rules");
  const severity = section(rulesBody, "## Severity").split("\n").filter((line) => !line.startsWith("- Recurring:")).join("\n");
  assert.ok(body.includes(severity), "Severity differs from the friction rules");
});

test("it leaves out the rules it doesn't use, and reads no rules file", () => {
  assert.ok(!/Wasted lines|- Recurring:|friction-rules\.md|Read the repo's own check command/.test(body));
});

// Where nobody can answer a prompt, an asked call is denied, so the submit
// tools need allow rules under both the plugin's and the connector's names.
test("docs/permissions.md gives allow rules for the capture run's tools under both prefixes", () => {
  const doc = readFileSync(join(ROOT, "docs/permissions.md"), "utf8");
  for (const tool of ["submit_friction", "submit_frictions", "report_client_error"]) {
    for (const prefix of ["mcp__plugin_quotient_agex__", "mcp__claude_ai_Quotient__"]) {
      assert.ok(doc.includes(`"${prefix}${tool}"`), prefix + tool);
    }
  }
});

// An uploaded Agent Skill's description may be at most 1,024 characters.
test("its name is quotient-capture, and its description fits an uploaded skill's limit", () => {
  assert.equal(data.name, "quotient-capture");
  assert.ok(data.description && data.description.length <= 1024, `${data.description?.length} characters`);
});

// A Managed Agents skill is only its own folder, and the agent definition sets
// the tool prefix and the permissions, so nothing may point outside the folder.
test("it needs nothing outside its folder: no plugin path, command, tool prefix or allowed-tools", () => {
  assert.equal(data["allowed-tools"], undefined);
  assert.ok(!/CLAUDE_PLUGIN_ROOT|!`|mcp__/.test(body));
});

// No quotient hook runs where this skill does, so these rules are the only
// thing keeping private text out of what teammates read.
test("it holds the text it sends to the plugin's What teammates see rules, word for word", () => {
  const { body: setup } = readFrontmatter(join(ROOT, "plugins/quotient/skills/setup/SKILL.md"));
  assert.ok(body.includes(section(setup, "## What teammates see")));
});

test("it sends every friction and the session in one submit_frictions call, with no id or cost", () => {
  assert.ok(body.includes("Call `submit_frictions` once"));
  assert.ok(body.includes('- `session`: `{ "source": "managed-agent" }`'));
  assert.ok(body.includes("or an empty list when you found none"));
  assert.ok(body.includes("Leave out `sessionId`, `runId`, `repository`, `occurrences` and `lines`, and never send a cost."));
  // Nothing measures cost where this skill runs, and a friction's cost is never estimated.
  assert.ok(!/what it cost|minutes and \d+ tool calls/.test(body), "the description asks for an estimated cost");
});

test("it skips sessions started by a quotient command", () => {
  const skip = section(body, "## 1. Skip throwaway sessions");
  assert.ok(skip.includes("its first prompt starts with `/quotient:`"));
  assert.ok(skip.includes("send nothing"));
  assert.ok(!skip.includes("temporary folder"));
});

test("it never asks, and finishes the run normally whatever Quotient does", () => {
  assert.ok(body.includes("Never ask anyone a question, and never wait for an answer."));
  assert.ok(body.includes("Never stop or fail the session because of this skill."));
  assert.ok(body.includes("write only `Quotient capture didn't finish.` and finish your run normally"));
  // Each failure branch is one bullet, and each must end the run with the same line.
  for (const branch of ["may still be connecting: call it once more.", "If a call returns any other error, or says the trial has ended"]) {
    const bullet = body.split("\n").find((line) => line.includes(branch));
    assert.ok(bullet, `no branch with "${branch}"`);
    assert.ok(bullet.includes("write only `Quotient capture didn't finish.` and finish your run normally"), `"${branch}" doesn't end the run`);
  }
  assert.ok(body.includes("Don't explain it, retry it or look for the cause."));
  assert.ok(body.includes("This is the only resend, whatever What teammates see says"), "the teammate rules' resend has no limit");
});
