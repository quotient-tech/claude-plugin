// Static checks on the quotient-capture skill. It runs where quotient's plugin
// and hooks don't, such as a Managed Agents session, so it carries its own copy
// of the friction rules and can't rely on a hook to catch what it sends.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const ROOT = join(import.meta.dirname, "..");
const SKILL_DIR = join(ROOT, "skills/quotient-capture");
const RULES_SOURCE = join(ROOT, "plugins/quotient/skills/friction-rules/SKILL.md");

test("the skill's friction rules are an exact copy of the plugin's, version included", () => {
  assert.equal(
    readFileSync(join(SKILL_DIR, "friction-rules.md"), "utf8"),
    readFileSync(RULES_SOURCE, "utf8"),
    "copy plugins/quotient/skills/friction-rules/SKILL.md to skills/quotient-capture/friction-rules.md",
  );
});
