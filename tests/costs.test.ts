import assert from "node:assert/strict";
import { test } from "node:test";

import { costOf, withCosts } from "../plugins/quotient/hooks/costs.ts";
import type { TranscriptLine } from "../plugins/quotient/hooks/digest.ts";

const USAGE = { input_tokens: 1, cache_creation_input_tokens: 20, cache_read_input_tokens: 300, output_tokens: 4_000 };

type Extra = { model?: string; usage?: Record<string, number> };

/**
 * Numbers transcript rows from 1.
 * @param rows - The rows, in order.
 * @returns The transcript's lines.
 */
function transcript(...rows: object[]): TranscriptLine[] {
  return rows.map((row, i) => ({ n: i + 1, text: JSON.stringify(row), bytes: 0 }));
}

const at = (second: number) => new Date(Date.UTC(2026, 10, 5, 10, 0, second)).toISOString();
const prompt = (second: number) => ({ type: "user", timestamp: at(second), message: { content: "Try again" } });
const call = (second: number, messageId: string, id: string, name = "Bash", { model = "claude-opus-5-5", usage = USAGE }: Extra = {}) => ({
  type: "assistant",
  timestamp: at(second),
  message: { id: messageId, model, usage, content: [{ type: "tool_use", id, name }] },
});
const result = (second: number, id: string) => ({
  type: "user",
  timestamp: at(second),
  message: { content: [{ type: "tool_result", tool_use_id: id }] },
});

// A prompt, two wasted calls, then useful work.
const SESSION = transcript(
  prompt(0),
  call(5, "msg_1", "a"),
  result(15, "a"),
  call(18, "msg_2", "b"),
  result(30, "b"),
  call(40, "msg_3", "c"),
);

test("costs: measures the cited lines, up to the result of their last call", () => {
  assert.deepEqual(costOf(SESSION, ["2-4"]), {
    agentMs: 30_000,
    inputTokens: 2,
    cacheWriteTokens: 40,
    cacheReadTokens: 600,
    outputTokens: 8_000,
    model: "claude-opus-5-5",
    toolCalls: 2,
  });
});

test("costs: takes lines as the digest marks them, one line alone, and counts overlapping ranges once", () => {
  assert.deepEqual(costOf(SESSION, ["L2-L4"]), costOf(SESSION, ["2-4"]));
  assert.deepEqual(costOf(SESSION, ["2", "4"]), costOf(SESSION, ["2-4"]));
  assert.deepEqual(costOf(SESSION, ["2-4", "3-4"]), costOf(SESSION, ["2-4"]));
});

test("costs: counts a request written over several lines once", () => {
  const lines = transcript(prompt(0), call(5, "msg_1", "a"), call(6, "msg_1", "b"), result(7, "a"), result(8, "b"));
  const costs = costOf(lines, ["2-3"]);
  assert.equal(costs.outputTokens, 4_000);
  assert.equal(costs.toolCalls, 2);
});

test("costs: counts a response's time from its first line, as its tokens cover all of it", () => {
  const lines = transcript(prompt(0), call(9, "msg_1", "a"), call(10, "msg_1", "b"), result(12, "b"));
  const { agentMs, outputTokens, toolCalls } = costOf(lines, ["3"]);
  assert.deepEqual({ agentMs, outputTokens, toolCalls }, { agentMs: 12_000, outputTokens: 4_000, toolCalls: 1 });
});

test("costs: leaves out the time spent waiting for the operator", () => {
  const typed = transcript(prompt(0), call(5, "msg_1", "a"), result(6, "a"), prompt(50), call(53, "msg_2", "b"), result(54, "b"));
  assert.equal(costOf(typed, ["2-5"]).agentMs, 10_000);
  const asked = transcript(prompt(0), call(5, "msg_1", "a", "AskUserQuestion"), result(50, "a"));
  assert.equal(costOf(asked, ["2"]).agentMs, 5_000);
});

test("costs: counts time once when lines were written out of order", () => {
  const lines = transcript(prompt(0), call(10, "msg_1", "a"), call(4, "msg_1", "b"), result(12, "a"), result(12, "b"));
  assert.equal(costOf(lines, ["2-3"]).agentMs, 12_000);
});

test("costs: sends only the time when the lines start another agent", () => {
  const lines = transcript(prompt(0), call(5, "msg_1", "a", "Agent"), result(60, "a"));
  assert.deepEqual(costOf(lines, ["2"]), { agentMs: 60_000 });
});

test("costs: names the model that used the most tokens, and ignores Claude Code's own messages", () => {
  const lines = transcript(
    prompt(0),
    call(1, "msg_1", "a", "Bash", { model: "claude-haiku-5-5" }),
    call(2, "msg_2", "b", "Bash", { usage: { ...USAGE, output_tokens: 9_000 } }),
    call(3, "none", "c", "Bash", { model: "<synthetic>", usage: {} }),
  );
  const costs = costOf(lines, ["2-4"]);
  assert.equal(costs.model, "claude-opus-5-5");
  assert.equal(costs.outputTokens, 13_000);
});

test("costs: leaves out a count the transcript doesn't give, never zero", () => {
  const { cache_read_input_tokens: _, ...usage } = USAGE;
  const costs = costOf(transcript(prompt(0), call(5, "msg_1", "a", "Bash", { usage })), ["2"]);
  assert.ok(!("cacheReadTokens" in costs));
  assert.equal(costs.outputTokens, 4_000);
});

for (const [name, cited] of [
  ["no lines", undefined],
  ["an empty list", []],
  ["a range past the transcript's end", ["2-99"]],
  ["a backward range", ["4-2"]],
  ["one bad range among good ones", ["2-4", "the retries"]],
  ["lines with no request on them", ["1"]],
] as const) {
  test(`costs: measures nothing for ${name}`, () => assert.deepEqual(costOf(SESSION, cited), {}));
}

const OCCURRENCE = { sessionId: "s1", occurredAt: at(0), count: 2 };

test("costs: replaces each occurrence's lines, and drops costs the agent sent itself", async () => {
  const input = { title: "Lint fails", occurrences: [{ ...OCCURRENCE, lines: ["2-4"], toolCalls: 99 }, { ...OCCURRENCE, sessionId: "cloud", agentMs: 99 }] };
  const sent = await withCosts(input, { s1: "/s1.jsonl" }, async () => SESSION);
  assert.deepEqual(sent, { title: "Lint fails", occurrences: [{ ...OCCURRENCE, ...costOf(SESSION, ["2-4"]) }, { ...OCCURRENCE, sessionId: "cloud" }] });
});

test("costs: fills every friction of a batch, reading each session once, and still sends one it can't read", async () => {
  const reads: string[] = [];
  const readLines = async (path: string) => {
    reads.push(path);
    if (path === "/gone.jsonl") throw new Error("no such file");
    return SESSION;
  };
  const friction = (sessionId: string) => ({ occurrences: [{ ...OCCURRENCE, sessionId, lines: ["2"] }] });
  const sent = await withCosts({ frictions: [friction("s1"), friction("s1"), friction("gone"), { title: "No occurrences" }] }, { s1: "/s1.jsonl", gone: "/gone.jsonl" }, readLines);
  const costs = costOf(SESSION, ["2"]);
  assert.deepEqual(sent.frictions, [
    { occurrences: [{ ...OCCURRENCE, ...costs }] },
    { occurrences: [{ ...OCCURRENCE, ...costs }] },
    { occurrences: [{ ...OCCURRENCE, sessionId: "gone" }] },
    { title: "No occurrences" },
  ]);
  assert.deepEqual(reads, ["/s1.jsonl", "/gone.jsonl"]);
});

test("costs: an occurrence that isn't an object doesn't stop the call", async () => {
  assert.deepEqual(await withCosts({ occurrences: [null] }, {}, async () => SESSION), { occurrences: [{}] });
});

test("costs: sends no time when nothing came before the cited lines", () => {
  assert.equal("agentMs" in costOf(transcript(call(5, "msg_1", "a")), ["1"]), false);
});

test("costs: a row with no timestamp doesn't stop the rest being timed", () => {
  const untimed = { ...call(0, "msg_1", "a"), timestamp: undefined };
  const lines = transcript(prompt(0), untimed, result(4, "a"), call(6, "msg_2", "b"), result(9, "b"));
  assert.equal(costOf(lines, ["2-5"]).agentMs, 9_000);
});

test("costs: names the model with the most tokens, even when another's usage lacks a count", () => {
  const { cache_read_input_tokens: _, ...partial } = USAGE;
  const lines = transcript(
    prompt(0),
    call(1, "msg_1", "a", "Bash", { model: "claude-haiku-5-5", usage: partial }),
    call(2, "msg_2", "b", "Bash", { model: "claude-opus-5-5", usage: { ...USAGE, output_tokens: 9_000 } }),
  );
  assert.equal(costOf(lines, ["2-3"]).model, "claude-opus-5-5");
});

test("costs: leaves out the operator's wait even when its line was written out of order", () => {
  const lines = transcript(
    prompt(0),
    call(5, "msg_1", "q", "AskUserQuestion"),
    call(6, "msg_1", "q2", "Bash"),
    call(53, "msg_2", "b"),
    result(50, "q"),
    call(54, "msg_3", "c"),
  );
  assert.equal(costOf(lines, ["2-6"]).agentMs, 10_000);
});

test("costs: sends nothing when a cited line was too large to read", () => {
  const lines = SESSION.map((line) => (line.n === 3 ? { ...line, text: null } : line));
  assert.deepEqual(costOf(lines, ["2-4"]), {});
});
