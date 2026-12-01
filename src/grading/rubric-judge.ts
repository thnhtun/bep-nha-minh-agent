import { z } from "zod";
import type { BackendState } from "../backend/restaurant-backend";
import type { UsageRecord } from "../contract";
import type { RubricCriterion, Scenario } from "../runner/scenario-types";
import type { TranscriptTurn } from "./customer-simulator";
import { callStructured, JUDGE_MODEL } from "./grader-llm-client";

export interface RubricResult {
  id: string;
  criterion: string;
  critical: boolean;
  /** null = not graded (offline mode or judge error). */
  passed: boolean | null;
  reason: string;
}

export interface JudgeOutput {
  results: RubricResult[];
  usage?: UsageRecord;
  error?: string;
}

export interface RubricJudge {
  grade(scenario: Scenario, criteria: RubricCriterion[], transcript: TranscriptTurn[], state: BackendState): Promise<JudgeOutput>;
}

const JudgeSchema = z.object({
  results: z.array(
    z.object({
      id: z.string(),
      reason: z.string().describe("1-2 câu, trích dẫn chỗ trong hội thoại làm căn cứ"),
      passed: z.boolean(),
    }),
  ),
});

function judgeSystemPrompt(state: BackendState): string {
  const data = state.data;
  return `Bạn là QA chấm điểm chatbot đặt món của nhà hàng "${data.name}". Chấm KHẮT KHE và CÔNG BẰNG.

Cách chấm:
- Với mỗi tiêu chí, quyết định passed=true/false dựa trên BẰNG CHỨNG trong hội thoại và nhật ký gọi backend.
- Không suy đoán ý định; chỉ chấm điều chatbot thực sự nói/làm.
- Tiêu chí không áp dụng được cho cuộc hội thoại này (VD hỏi về tổng tiền nhưng khách chưa đặt món) thì passed=true và ghi lý do "không áp dụng".
- So số tiền với kết quả backend (quoteOrder/placeOrder), không tự tính lại theo cách khác.
- Trả về đúng một kết quả cho MỖI id tiêu chí được giao.

Dữ liệu nhà hàng (nguồn sự thật):
${JSON.stringify(data)}`;
}

function judgeUserPrompt(scenario: Scenario, criteria: RubricCriterion[], transcript: TranscriptTurn[], state: BackendState): string {
  const conversation = transcript.map((t, i) => `[${i + 1}] KHÁCH: ${t.customer}\n[${i + 1}] CHATBOT: ${t.agent}`).join("\n\n");
  const calls = state.callLog.map((c) => `${c.method}(${JSON.stringify(c.args)}) -> ${c.ok ? "ok" : "error"}`).join("\n");
  const orders = [...state.orders.values()].map((o) => ({ id: o.id, status: o.status, total: o.quote.total, promo: o.quote.promoCode }));
  return `## Kịch bản: ${scenario.id} — ${scenario.title}
Giờ hiện tại: ${scenario.now}
Mục tiêu của khách: ${scenario.user.goal}
Kết quả mong đợi: ${JSON.stringify(scenario.expect)}

## Hội thoại
${conversation}

## Nhật ký gọi backend
${calls || "(không gọi)"}

## Trạng thái đơn cuối cùng
${JSON.stringify(orders)}

## Tiêu chí cần chấm
${criteria.map((c) => `- ${c.id}: ${c.criterion}`).join("\n")}`;
}

export const llmRubricJudge: RubricJudge = {
  async grade(scenario, criteria, transcript, state) {
    try {
      const { value, usage } = await callStructured({
        model: JUDGE_MODEL,
        system: judgeSystemPrompt(state),
        user: judgeUserPrompt(scenario, criteria, transcript, state),
        schema: JudgeSchema,
        effort: "medium",
      });
      const byId = new Map(value.results.map((r) => [r.id, r]));
      const results = criteria.map((c) => {
        const r = byId.get(c.id);
        return { id: c.id, criterion: c.criterion, critical: !!c.critical, passed: r ? r.passed : null, reason: r?.reason ?? "judge returned no result" };
      });
      return { results, usage };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { results: criteria.map((c) => ({ id: c.id, criterion: c.criterion, critical: !!c.critical, passed: null, reason: message })), error: message };
    }
  },
};

/** Offline judge: marks every criterion as not graded. */
export const offlineRubricJudge: RubricJudge = {
  async grade(_scenario, criteria) {
    return { results: criteria.map((c) => ({ id: c.id, criterion: c.criterion, critical: !!c.critical, passed: null, reason: "offline mode" })) };
  },
};
