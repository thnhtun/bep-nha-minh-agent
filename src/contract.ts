/**
 * The contract your agent must implement.
 *
 * Your agent file must export `createAgent: CreateAgent`. The eval runner calls it once per
 * conversation, then calls `respond()` once per customer message.
 */
import type { RestaurantBackend } from "./backend/restaurant-backend";

export type { RestaurantBackend } from "./backend/restaurant-backend";
export type * from "./backend/restaurant-types";

/** Token usage of ONE model API call (or the per-turn sum for one model). */
export interface UsageRecord {
  /** Model id, e.g. "claude-opus-5-5". Used to look up pricing. */
  model: string;
  /** Uncached input tokens (`usage.input_tokens`). */
  inputTokens: number;
  outputTokens: number;
  /** `usage.cache_creation_input_tokens` */
  cacheCreationInputTokens?: number;
  /** `usage.cache_read_input_tokens` */
  cacheReadInputTokens?: number;
}

export interface AgentTurnResult {
  /** Text shown to the customer. */
  reply: string;
  /**
   * Usage of every model call made while producing this reply (main loop, subagents, classifiers...).
   * Report per-turn values, not running totals.
   */
  usage: UsageRecord[];
}

export interface AgentContext {
  /** Mock restaurant API for this conversation. Each conversation gets a fresh backend. */
  backend: RestaurantBackend;
  /** Current time for this conversation (ISO 8601, +07:00). Use it instead of the real clock. */
  now: string;
  /** Unique id per conversation, handy for logs. */
  conversationId: string;
}

export interface RestaurantAgent {
  respond(customerMessage: string): Promise<AgentTurnResult>;
  /** Optional cleanup (close sessions, flush logs). */
  close?(): Promise<void>;
}

export type CreateAgent = (ctx: AgentContext) => RestaurantAgent | Promise<RestaurantAgent>;
