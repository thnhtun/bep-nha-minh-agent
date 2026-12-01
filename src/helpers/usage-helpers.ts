import type { UsageRecord } from "../contract";

/** Shape of `response.usage` from the Messages API (@anthropic-ai/sdk). */
export interface MessagesApiUsage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}

/** Converts one Messages API response's usage into a UsageRecord. */
export function fromMessagesApiUsage(model: string, usage: MessagesApiUsage): UsageRecord {
  return {
    model,
    inputTokens: usage.input_tokens,
    outputTokens: usage.output_tokens,
    cacheCreationInputTokens: usage.cache_creation_input_tokens ?? 0,
    cacheReadInputTokens: usage.cache_read_input_tokens ?? 0,
  };
}

/** Shape of one entry of `modelUsage` on a Claude Agent SDK result message. */
export interface AgentSdkModelUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadInputTokens: number;
  cacheCreationInputTokens: number;
}

/**
 * The Agent SDK's `result.modelUsage` is a running total for the session, so a resumed session
 * reports earlier turns again. This tracker turns those totals into per-turn deltas.
 *
 *   const tracker = new AgentSdkUsageTracker();
 *   // after each query(): usage = tracker.delta(resultMessage.modelUsage)
 */
export class AgentSdkUsageTracker {
  #previous = new Map<string, AgentSdkModelUsage>();

  delta(modelUsage: Record<string, AgentSdkModelUsage>): UsageRecord[] {
    const records: UsageRecord[] = [];
    for (const [model, current] of Object.entries(modelUsage)) {
      const prev = this.#previous.get(model);
      const d = {
        model,
        inputTokens: current.inputTokens - (prev?.inputTokens ?? 0),
        outputTokens: current.outputTokens - (prev?.outputTokens ?? 0),
        cacheCreationInputTokens: current.cacheCreationInputTokens - (prev?.cacheCreationInputTokens ?? 0),
        cacheReadInputTokens: current.cacheReadInputTokens - (prev?.cacheReadInputTokens ?? 0),
      };
      // A drop means the SDK restarted its running total (e.g. new session): use the raw value.
      const restarted = d.inputTokens < 0 || d.outputTokens < 0 || d.cacheCreationInputTokens < 0 || d.cacheReadInputTokens < 0;
      records.push(restarted ? { model, ...current } : d);
      this.#previous.set(model, { ...current });
    }
    return records.filter((r) => r.inputTokens + r.outputTokens + (r.cacheCreationInputTokens ?? 0) + (r.cacheReadInputTokens ?? 0) > 0);
  }
}
