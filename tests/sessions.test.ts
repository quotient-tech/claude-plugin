import assert from "node:assert/strict";
import { test } from "node:test";

import { cloudSessionIdsFrom, heldVerdict, holdsTeammateText, transcriptFindArgs } from "../plugins/quotient/hooks/sessions.ts";

const PROJECTS = "/home/op/.claude/projects";
const FIND = ["find", PROJECTS, "-mindepth", "2", "-maxdepth", "2", "-type", "f", "-name", "*.jsonl"];

test("the last days' transcripts are found by modification age", () => {
  assert.deepEqual(transcriptFindArgs(PROJECTS, { days: 14 }), [...FIND, "-mtime", "-14"]);
});

test("a pinned window finds the transcripts modified within its days", () => {
  assert.deepEqual(transcriptFindArgs(PROJECTS, { start: "2020-01-01", end: "2020-01-15" }), [
    ...FIND,
    "-newermt",
    "2020-01-01",
    "!",
    "-newermt",
    "2020-01-15",
  ]);
});

test("grep's exit code says whether a transcript holds teammates' fixes", () => {
  assert.equal(heldVerdict(0), "holds");
  assert.equal(heldVerdict(1), "clean");
  assert.equal(heldVerdict(2), "unchecked");
  assert.equal(heldVerdict(undefined), "unchecked");
});

// The shape of `TEAMMATE_TOOL_USE` in sandbox.ts, which node tests can't import.
const TEAMMATE_TOOL_USE = '"name":"mcp__[^"]*__list_(my|teammate)_frictions"';

test("lines read from a transcript are checked for teammates' fixes themselves", () => {
  const call = JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "mcp__plugin_quotient_agex__list_my_frictions" }] } });
  const quoted = JSON.stringify({ type: "user", message: { content: "I ran mcp__plugin_quotient_agex__list_my_frictions earlier" } });
  assert.equal(holdsTeammateText([{ text: "{}" }, { text: call }], TEAMMATE_TOOL_USE), true);
  assert.equal(holdsTeammateText([{ text: "{}" }, { text: quoted }, { text: null }], TEAMMATE_TOOL_USE), false);
});

const A = "session_01AAAAAAAAAAAAAAAAAAAAAAAA";
const B = "session_01BBBBBBBBBBBBBBBBBBBBBBBB";
const C = "session_01CCCCCCCCCCCCCCCCCCCCCCCC";

test("cloud session ids come from every repo's trailers, newest commit first, each once", () => {
  const repo1 = `1700000300\thttps://claude.ai/code/${A}\n1700000100\thttps://claude.ai/code/${B}\n`;
  const repo2 = `1700000200\thttps://claude.ai/code/${B}\n1700000050\thttps://claude.ai/code/${C}\n`;
  assert.deepEqual(cloudSessionIdsFrom([repo1, repo2], ""), [A, B, C]);
});

test("a session a local transcript links to is left out", () => {
  const log = `1700000300\thttps://claude.ai/code/${A}\n1700000100\thttps://claude.ai/code/${B}\n`;
  const local = `"type":"remote_session_change","url":"https://claude.ai/code/${A}"\n`;
  assert.deepEqual(cloudSessionIdsFrom([log], local), [B]);
});

test("cloud session ids stop at the most asked for", () => {
  const log = Array.from({ length: 40 }, (_, i) => `${1700000000 + i}\thttps://claude.ai/code/session_01${String(i).padStart(24, "0")}`).join("\n");
  const ids = cloudSessionIdsFrom([log], "");
  assert.equal(ids.length, 30);
  assert.equal(ids[0], `session_01${"39".padStart(24, "0")}`);
});

test("a commit line with no session or no time gives no id", () => {
  const log = `1700000300\t\nnot-a-time\thttps://claude.ai/code/${A}\n\n1700000100\thttps://claude.ai/code/${B}\n`;
  assert.deepEqual(cloudSessionIdsFrom([log], ""), [B]);
});
