// Measures what a friction cost in a session, from the transcript lines the
// reviewing agent cites, and puts it in the submit call before it leaves.
// Only numbers and the model's name come out, never transcript text. Pure:
// the caller reads the transcript.
import type { TranscriptLine } from './digest.ts'

/** What a friction cost in one session. A cost that couldn't be measured is missing, never zero. */
export type Costs = {
  agentMs?: number
  inputTokens?: number
  cacheWriteTokens?: number
  cacheReadTokens?: number
  outputTokens?: number
  model?: string
  toolCalls?: number
}

type Range = { from: number; to: number }
type Usage = { input_tokens: number; cache_creation_input_tokens: number; cache_read_input_tokens: number; output_tokens: number }
type Block = { type: string; id: string; name: string; tool_use_id: string }
type Row = {
  type: string
  timestamp: string
  message?: { id: string; model: string; usage: Usage; content: string | Block[] }
}

// What an occurrence may hold that only this module may send on, or that never is.
const MEASURED_HERE = ['lines', 'agentMs', 'inputTokens', 'cacheWriteTokens', 'cacheReadTokens', 'outputTokens', 'model', 'toolCalls']
// Calls that start other agents, whose tokens and calls are in transcripts of their own.
const AGENT_TOOLS = ['Agent', 'Task', 'Workflow']
// Calls whose result waits on the operator, not the agent.
const OPERATOR_TOOLS = ['AskUserQuestion', 'ExitPlanMode']

/**
 * Reads cited line ranges, such as `120-180`, `L120-L180` or `95`.
 *
 * @param cited - What the agent sent
 * @param total - How many lines the transcript has
 * @returns The ranges, or none when any of them isn't a range of the transcript's lines
 */
function rangesFrom(cited: unknown, total: number): Range[] {
  if (!Array.isArray(cited)) return []
  const ranges = cited.map(one => {
    const [, from, to = from] = /^L?(\d+)(?:-L?(\d+))?$/.exec(String(one)) ?? []
    return { from: Number(from), to: Number(to) }
  })
  return ranges.every(({ from, to }) => from >= 1 && from <= to && to <= total) ? ranges : []
}

/**
 * Measures what the cited lines cost: the API requests and tool calls on
 * them, and the agent's time up to the result of their last call, leaving out
 * the time spent waiting for the operator. When they start another agent,
 * only the time is measured.
 *
 * @param lines - The transcript's lines, numbered from 1
 * @param cited - The line ranges the agent sent, such as `["120-180"]`
 * @returns The costs that could be measured
 */
export function costOf(lines: readonly TranscriptLine[], cited: unknown): Costs {
  const ranges = rangesFrom(cited, lines.length)
  const isIn = (within: readonly Range[], n: number) => within.some(({ from, to }) => n >= from && n <= to)
  // A cited line too large to read could hide calls and usage, so no total would be complete.
  if (lines.some(({ n, text }) => text === null && isIn(ranges, n))) return {}
  const rows: { n: number; at: number; isWait: boolean }[] = []
  const calls = new Map<string, { n: number; name: string }>()
  const starts = new Map<string, number>()
  const requests = new Map<string, { model: string; usage: Usage }>()
  const timed = [...ranges]
  for (const { n, text } of lines) {
    let row: Row
    try {
      row = JSON.parse(text ?? '') as Row
    } catch {
      continue
    }
    if (row.type !== 'user' && row.type !== 'assistant') continue
    const content = row.message?.content
    const blocks = Array.isArray(content) ? content : []
    for (const { type, id, name } of blocks) if (type === 'tool_use') calls.set(id, { n, name })
    const answered = blocks.flatMap(block => (block.type === 'tool_result' ? (calls.get(block.tool_use_id) ?? []) : []))
    for (const call of answered) if (isIn(ranges, call.n)) timed.push({ from: call.n, to: n })
    const isWait = row.type === 'user' && answered.every(call => OPERATOR_TOOLS.includes(call.name))
    const at = Date.parse(row.timestamp)
    if (!Number.isNaN(at)) rows.push({ n, at, isWait })
    // Claude Code's own messages carry the model `<synthetic>`.
    if (row.type !== 'assistant' || row.message?.usage === undefined || row.message.model === '<synthetic>') continue
    // A response is written over several lines, each with the whole request's
    // usage, so its time counts from its first line too.
    const { id } = row.message
    if (!starts.has(id)) starts.set(id, n)
    if (isIn(ranges, n)) {
      requests.set(id, row.message)
      timed.push({ from: starts.get(id) ?? n, to: n })
    }
  }
  if (requests.size === 0) return {}

  let agentMs = 0
  // Lines can be written out of order, so each gap is measured in time order.
  const byTime = [...rows].sort((a, b) => a.at - b.at)
  let latest = byTime[0]?.at ?? NaN
  for (const { n, at, isWait } of byTime) {
    if (!isWait && isIn(timed, n)) agentMs += at - latest
    latest = at
  }
  const citedCalls = [...calls.values()].filter(call => isIn(ranges, call.n))
  if (citedCalls.some(call => AGENT_TOOLS.includes(call.name))) return measured({ agentMs })

  const total = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 }
  const byModel = new Map<string, number>()
  for (const { model, usage } of requests.values()) {
    const { input_tokens: input, cache_creation_input_tokens: cacheWrite, cache_read_input_tokens: cacheRead, output_tokens: output } = usage
    total.input += input
    total.cacheWrite += cacheWrite
    total.cacheRead += cacheRead
    total.output += output
    // Ranked by the counts present, so one missing count doesn't hide a model's tokens.
    const used = [input, cacheWrite, cacheRead, output].reduce((sum, count) => sum + (count ?? 0), 0)
    byModel.set(model, (byModel.get(model) ?? 0) + used)
  }
  return measured({
    agentMs,
    inputTokens: total.input,
    cacheWriteTokens: total.cacheWrite,
    cacheReadTokens: total.cacheRead,
    outputTokens: total.output,
    model: [...byModel].sort((a, b) => b[1] - a[1])[0]?.[0],
    toolCalls: citedCalls.length,
  })
}

/**
 * Leaves out the costs that couldn't be measured.
 *
 * @param costs - The costs, `NaN` where a field was missing, and no time when nothing came before the lines
 * @returns The rest
 */
function measured(costs: Costs): Costs {
  return Object.fromEntries(Object.entries(costs).filter(([key, cost]) => !Number.isNaN(cost) && !(key === 'agentMs' && cost === 0)))
}

/**
 * Replaces the `lines` each occurrence of a submit call cites with what they
 * cost. Any cost the agent sent itself is dropped: only measured ones are
 * sent. A session that can't be read gets no costs, and the call still goes.
 *
 * @param input - A `submit_friction` or `submit_frictions` call's input
 * @param listed - The transcripts this run listed, by session: the only ones measured
 * @param readLines - Reads a transcript's lines, by its path
 * @returns The input to send
 */
export async function withCosts<T extends object>(
  input: T,
  listed: Record<string, string>,
  readLines: (path: string) => Promise<TranscriptLine[]>,
): Promise<T> {
  const read = new Map<string, Promise<TranscriptLine[]>>()
  const priced = async (occurrence: Record<string, unknown> | null) => {
    const sent = Object.fromEntries(Object.entries(occurrence ?? {}).filter(([key]) => !MEASURED_HERE.includes(key)))
    const id = String(sent.sessionId)
    const path = Object.hasOwn(listed, id) ? listed[id] : undefined
    if (path === undefined) return sent
    if (!read.has(path)) read.set(path, readLines(path).catch(() => []))
    return { ...sent, ...costOf((await read.get(path)) ?? [], occurrence?.lines) }
  }
  const filled = async (friction: Record<string, unknown>) =>
    Array.isArray(friction.occurrences) ? { ...friction, occurrences: await Promise.all(friction.occurrences.map(priced)) } : friction
  const { frictions } = input as { frictions?: unknown }
  return (Array.isArray(frictions) ? { ...input, frictions: await Promise.all(frictions.map(filled)) } : await filled(input as Record<string, unknown>)) as T
}
