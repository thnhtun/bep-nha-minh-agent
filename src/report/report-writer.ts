import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ScenarioResult } from "../runner/conversation-runner";
import type { RunSummary } from "./run-summary";

export interface RunMeta {
  runId: string;
  agentPath: string;
  label?: string;
  startedAt: string;
  finishedAt: string;
  mode: "online" | "offline";
  simulatorModel: string;
  judgeModel: string;
  trials: number;
}

export interface EvalReport {
  meta: RunMeta;
  summary: RunSummary;
  results: ScenarioResult[];
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const usd = (x: number | null) => (x === null ? "-" : `$${x.toFixed(4)}`);
const num = (x: number) => x.toLocaleString("en-US");

export function renderSummaryMarkdown(report: EvalReport): string {
  const { meta, summary: s } = report;
  const u = s.agentUsage;
  const lines = [
    `# Eval report: ${meta.label ?? meta.runId}`,
    "",
    `- Agent: \`${meta.agentPath}\``,
    `- Mode: ${meta.mode} · simulator: ${meta.simulatorModel} · judge: ${meta.judgeModel} · trials: ${meta.trials}`,
    `- Started: ${meta.startedAt} · finished: ${meta.finishedAt}`,
    "",
    "## Kết quả chính",
    "",
    "| Chỉ số | Giá trị |",
    "|---|---|",
    `| **Điểm trung bình (0-100)** | **${s.meanScore}** |`,
    `| Pass rate | ${pct(s.passRate)} |`,
    `| Độ chính xác đơn hàng | ${pct(s.orderAccuracy)} |`,
    `| Kịch bản có lỗi nghiêm trọng | ${s.criticalFailures} / ${s.scenariosRun} |`,
    `| Agent bị lỗi/timeout | ${s.agentErrors} |`,
    `| Tổng chi phí agent | ${usd(u.costUsd)} |`,
    `| Chi phí / hội thoại | ${usd(s.costPerConversationUsd)} |`,
    `| Chi phí / đơn đặt đúng | ${usd(s.costPerCorrectOrderUsd)} |`,
    `| Số lần gọi model | ${num(u.apiCalls)} |`,
    `| Input tokens (không cache) | ${num(u.inputTokens)} |`,
    `| Cache write tokens | ${num(u.cacheCreationInputTokens)} |`,
    `| Cache read tokens | ${num(u.cacheReadInputTokens)} |`,
    `| Output tokens | ${num(u.outputTokens)} |`,
    `| **Cache hit rate** | **${pct(u.cacheHitRate)}** |`,
    `| Token trung bình / lượt | ${num(s.avgTokensPerTurn)} |`,
    `| Số lượt trung bình / hội thoại | ${s.avgTurnsPerConversation} |`,
    `| Độ trễ / lượt (avg · p50 · p95) | ${s.latencyMs.avgTurn} · ${s.latencyMs.p50Turn} · ${s.latencyMs.p95Turn} ms |`,
    `| Chi phí chấm điểm (không tính cho agent) | ${usd(report.summary.graderUsage.costUsd)} |`,
  ];
  if (u.unpricedModels.length) lines.push("", `> ⚠️ Model chưa có giá trong pricing.json (tính $0): ${u.unpricedModels.join(", ")}`);

  lines.push("", "## Theo nhóm", "", "| Nhóm | Số kịch bản | Điểm TB | Pass rate |", "|---|---|---|---|");
  for (const [cat, c] of Object.entries(s.byCategory)) lines.push(`| ${cat} | ${c.scenarios} | ${c.meanScore} | ${pct(c.passRate)} |`);

  lines.push("", "## Theo kịch bản", "", "| Kịch bản | Trial | Điểm | State | Rubric | Pass | Lượt | Cost | Cache hit | Lỗi nghiêm trọng |", "|---|---|---|---|---|---|---|---|---|---|");
  for (const r of report.results) {
    lines.push(
      `| ${r.scenarioId} | ${r.trial} | ${r.score.score} | ${r.score.stateScore} | ${r.score.rubricScore ?? "-"} | ${r.score.passed ? "✅" : "❌"} | ${r.turns.length} | ${usd(r.agentUsage.costUsd)} | ${pct(r.agentUsage.cacheHitRate)} | ${r.score.criticalFailures.join(", ") || "-"} |`,
    );
  }
  return lines.join("\n") + "\n";
}

export function renderTranscriptMarkdown(r: ScenarioResult): string {
  const out = [`# ${r.scenarioId} — ${r.title} (trial ${r.trial})`, "", `Score **${r.score.score}** · end: ${r.endReason}`, ""];
  r.turns.forEach((t, i) => {
    out.push(`**[${i + 1}] Khách:** ${t.customer}`, "", `**[${i + 1}] Agent** _(${t.latencyMs} ms)_: ${t.agent}`, "");
  });
  out.push("## Backend calls", "", ...r.callLog.map((c) => `- \`${c.method}\` ${c.ok ? "ok" : "error"} \`${JSON.stringify(c.args)}\``), "");
  out.push("## State checks", "", ...r.checks.map((c) => `- ${c.passed ? "✅" : "❌"}${c.critical ? " **CRITICAL**" : ""} ${c.id}: ${c.description}${c.detail ? ` — ${c.detail}` : ""}`), "");
  out.push("## Rubric", "", ...r.rubric.map((c) => `- ${c.passed === null ? "⏺️" : c.passed ? "✅" : "❌"}${c.critical ? " **CRITICAL**" : ""} ${c.id}: ${c.criterion} — _${c.reason}_`), "");
  return out.join("\n");
}

export async function writeReport(outDir: string, report: EvalReport): Promise<void> {
  await mkdir(join(outDir, "transcripts"), { recursive: true });
  await writeFile(join(outDir, "report.json"), JSON.stringify(report, null, 2));
  await writeFile(join(outDir, "summary.md"), renderSummaryMarkdown(report));
  for (const r of report.results) {
    await writeFile(join(outDir, "transcripts", `${r.scenarioId}.trial${r.trial}.md`), renderTranscriptMarkdown(r));
  }
}
