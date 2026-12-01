import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { CreateAgent } from "../contract";

/** Imports an agent file and returns its `createAgent` (named or default export). */
export async function loadAgentModule(path: string): Promise<{ agentPath: string; createAgent: CreateAgent }> {
  const agentPath = resolve(process.cwd(), path);
  const mod = (await import(pathToFileURL(agentPath).href)) as { createAgent?: CreateAgent; default?: CreateAgent };
  const createAgent = mod.createAgent ?? mod.default;
  if (typeof createAgent !== "function") throw new Error(`${agentPath} must export createAgent`);
  return { agentPath, createAgent };
}
