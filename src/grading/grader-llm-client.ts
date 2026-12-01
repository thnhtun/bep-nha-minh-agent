import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import type { UsageRecord } from "../contract";

/** Models used by the grader itself. Their cost is reported separately, never charged to the agent. */
export const SIMULATOR_MODEL = process.env.EVAL_SIMULATOR_MODEL ?? "claude-opus-5-5";
export const JUDGE_MODEL = process.env.EVAL_JUDGE_MODEL ?? "claude-opus-5-5";

let client: Anthropic | undefined;
function getClient(): Anthropic {
  client ??= new Anthropic();
  return client;
}

export interface StructuredCallInput<S extends z.ZodType> {
  model: string;
  /** Stable text first so it can be cached across calls. */
  system: string;
  user: string;
  schema: S;
  effort?: "low" | "medium" | "high";
}

export interface StructuredCallOutput<T> {
  value: T;
  usage: UsageRecord;
}

/** One structured-output call. The system prompt is cached (it is identical across scenarios). */
export async function callStructured<S extends z.ZodType>(
  input: StructuredCallInput<S>,
): Promise<StructuredCallOutput<z.infer<S>>> {
  const response = await getClient().messages.parse({
    model: input.model,
    max_tokens: 16000,
    system: [{ type: "text", text: input.system, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: input.user }],
    output_config: { effort: input.effort ?? "medium", format: zodOutputFormat(input.schema) },
  });

  if (response.stop_reason === "refusal") {
    throw new Error(`Grader model refused (${response.stop_details?.category ?? "unknown"})`);
  }
  if (response.stop_reason === "max_tokens") throw new Error("Grader output hit max_tokens");
  if (response.parsed_output == null) throw new Error("Grader output did not match the schema");

  return {
    value: response.parsed_output as z.infer<S>,
    usage: {
      model: input.model,
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
      cacheCreationInputTokens: response.usage.cache_creation_input_tokens ?? 0,
      cacheReadInputTokens: response.usage.cache_read_input_tokens ?? 0,
    },
  };
}
