import { describe, expect, it } from "vitest";
import { COMMITTED_DISCOUNT, LEVER_ORDER, estimateLine, estimateWorkload } from "@/lib/engine/cost";
import { MODELS } from "@/lib/pricing/catalog";
import { QUALITY_REQUIREMENTS, TASK_TYPES, type WorkloadLine } from "@/lib/workload/schema";
import { expectMoney, priced, qaLine, saving, type PricedLine } from "./helpers";

const run = (o: Parameters<typeof qaLine>[0]) => priced(estimateLine(qaLine(o)));

function checkWaterfall(r: PricedLine, label: string) {
  expect(r.levers.map((l) => l.lever), label).toEqual([...LEVER_ORDER]);
  const total = r.levers.reduce((s, l) => s + l.saving, 0);
  expectMoney(total, r.currentMonthly - r.optimisedMonthly, `${label} sum`);
  for (const l of r.levers) {
    expect(l.saving, `${label} ${l.lever}`).toBeGreaterThanOrEqual(0);
    expect(l.applied, `${label} ${l.lever}`).toBe(l.saving > 0);
  }
  expect(r.optimisedMonthly, label).toBeGreaterThanOrEqual(0);
  expect(r.optimisedMonthly, label).toBeLessThanOrEqual(r.currentMonthly);
  // The committed 20% comes last, so it is a quarter of what is left after it.
  if (r.currentMonthly > 0) expectMoney(saving(r, "committed"), r.optimisedMonthly * (COMMITTED_DISCOUNT / (1 - COMMITTED_DISCOUNT)), `${label} committed`);
}

describe("QA: waterfall, worked out by hand", () => {
  // A and B were first written when routing ignored the task check (routing saved $66.50 and
  // $64.125). On 15 Dec the owner ruled that routing must pass the same task check as the
  // downgrade. Haiku 5.5 fails the agentic check against Fable (35.4 vs 76.4), so these lines
  // are no longer routed and the expected values were recalculated by hand.

  it("downgrade, caching and committed on one line, with no routing (Fable 5.2, agentic, 50% prefix)", () => {
    // 1. Current: 100k x (2,000 x $8 + 500 x $40) = $3,600.
    // 2. Downgrade to Sonnet 5.5 (Haiku fails agentic): $900. Saves $2,700.
    // 3. Caching on Sonnet: fresh $200 + output $500 + 8,640 writes $21.60 + 91,360 reads $9.136 = $730.736. Saves $169.264.
    // 4. Batch: nothing batchable. Saves $0.
    // 5. Routing: Haiku 5.5 fails the agentic check. Saves $0.
    // 6. Committed 20% of $730.736 = $146.1472. Final $584.5888.
    const r = run({ modelId: "claude-fable-5-2", taskType: "agentic", cachedPrefixShare: 0.5 });
    const expected = { downgrade: 2_700, caching: 169.264, batch: 0, routing: 0, committed: 146.1472 };
    for (const [lever, value] of Object.entries(expected)) expectMoney(saving(r, lever), value, lever);
    expectMoney(r.optimisedMonthly, 584.5888);
    checkWaterfall(r, "A");
  });

  it("downgrade, batch and committed on one line, with no routing (Fable 5.2, agentic, half batchable)", () => {
    // Downgrade: $3,600 to $900. Batch on Sonnet: 50k at $9,000/1M = $450 + 50k at $4,500/1M = $225, saves $225 (not $900: it is
    // measured on the downgraded bill). Routing: none (Haiku fails agentic). Committed 20% of $675 = $135. Final $540.
    const r = run({ modelId: "claude-fable-5-2", taskType: "agentic", batchableShare: 0.5 });
    const expected = { downgrade: 2_700, caching: 0, batch: 225, routing: 0, committed: 135 };
    for (const [lever, value] of Object.entries(expected)) expectMoney(saving(r, lever), value, lever);
    expectMoney(r.optimisedMonthly, 540);
    checkWaterfall(r, "B");
  });

  it("batch and committed on one line, with routing shown but not counted (Mistral Large 4, cheapest, code, half batchable)", () => {
    // Current: 100k x (2,000 x $0.70 + 500 x $2.10) = $245. Downgrade: Small 4 fails code (0.0 vs 15.0), $0.
    // Batch: 50k standard $122.50 + 50k at half $61.25 = $183.75, saves $61.25.
    // Routing 15% to Ministral 3 8B would give (worked out by hand):
    //   Large 4: 42.5k standard x $2,450/1M = $104.125 + 42.5k batch x $1,225/1M = $52.0625;
    //   Ministral: 7.5k standard x 2,500 x $0.15 / 1M = $2.8125 + 7.5k batch at half = $1.40625.
    //   Total $160.40625, a potential $23.34375. Since 16 Dec it is not counted: nothing measures
    //   Ministral on simple code edits (it was counted, marked uncertain, before).
    // Committed 20% of $183.75 = $36.75. Final $147.
    const r = run({ provider: "mistral", modelId: "mistral-large-4", quality: "cheapest", taskType: "code", batchableShare: 0.5 });
    const expected = { downgrade: 0, caching: 0, batch: 61.25, routing: 0, committed: 36.75 };
    for (const [lever, value] of Object.entries(expected)) expectMoney(saving(r, lever), value, lever);
    expectMoney(r.optimisedMonthly, 147);
    expectMoney(r.routingDecision.potential!.routingStepSaving, 23.34375);
    checkWaterfall(r, "C");
  });
});

describe("QA: waterfall invariants across lever combinations", () => {
  const originals = [
    ["anthropic", "claude-fable-5-2"],
    ["openai", "gpt-6.3-astra"],
    ["google", "gemini-4-carbon"],
    ["mistral", "mistral-large-4"],
    ["deepseek", "deepseek-v4-pro"],
    ["together", "moonshotai/Kimi-K3.1-Pro"],
    ["openai", "gpt-4o"],
  ] as const;

  it("never double counts, never goes negative and never shows a cost increase as a saving", () => {
    let checked = 0;
    for (const [provider, modelId] of originals) {
      for (const quality of QUALITY_REQUIREMENTS) {
        for (const taskType of TASK_TYPES) {
          for (const cachedPrefixShare of [0, 0.6, 1]) {
            for (const batchableShare of [0, 0.5, 1]) {
              for (const requestsPerMonth of [500, 100_000]) {
                const r = run({ provider, modelId, quality, taskType, cachedPrefixShare, batchableShare, requestsPerMonth });
                checkWaterfall(r, `${modelId} ${quality} ${taskType} p${cachedPrefixShare} b${batchableShare} n${requestsPerMonth}`);
                if (cachedPrefixShare === 0) expect(saving(r, "caching")).toBe(0);
                if (batchableShare === 0) expect(saving(r, "batch")).toBe(0);
                if (quality === "frontier") expect(saving(r, "routing")).toBe(0);
                checked++;
              }
            }
          }
        }
      }
    }
    expect(checked).toBe(7 * 3 * 6 * 3 * 3 * 2);
  });

  it("adds lever totals across lines to the workload saving", () => {
    const lines: WorkloadLine[] = originals.map(([provider, modelId], i) =>
      qaLine({ id: `l${i}`, provider, modelId, taskType: TASK_TYPES[i % 6], cachedPrefixShare: 0.4, batchableShare: 0.3 }),
    );
    const w = estimateWorkload({ lines });
    expectMoney(w.leverTotals.reduce((s, t) => s + t.saving, 0), w.monthlySaving);
    for (const t of w.leverTotals) {
      const perLine = w.lines.reduce((s, l) => s + (l.status === "ok" ? saving(l, t.lever) : 0), 0);
      expectMoney(t.saving, perLine, t.lever);
    }
  });
});

describe("QA: robustness", () => {
  it("does not change the catalogue while estimating", () => {
    const before = JSON.stringify(MODELS);
    for (const model of MODELS) {
      for (const quality of QUALITY_REQUIREMENTS) run({ provider: model.provider, modelId: model.id, quality, cachedPrefixShare: 0.5, batchableShare: 0.5 });
    }
    expect(JSON.stringify(MODELS)).toBe(before);
  });

  it("gives the same answer for the same input", () => {
    const line = qaLine({ modelId: "claude-fable-5-2", taskType: "rag", cachedPrefixShare: 0.3, batchableShare: 0.7 });
    expect(JSON.stringify(estimateLine(line))).toBe(JSON.stringify(estimateLine({ ...line })));
  });

  it("writes reasons and trade-offs with no NaN, undefined, Infinity or null in them, as one-sentence reasons", () => {
    for (const model of MODELS) {
      for (const quality of QUALITY_REQUIREMENTS) {
        for (const taskType of TASK_TYPES) {
          for (const requestsPerMonth of [0, 1, 100_000]) {
            const r = run({ provider: model.provider, modelId: model.id, quality, taskType, requestsPerMonth, cachedPrefixShare: 0.5, batchableShare: 0.5 });
            const texts = [r.reason, r.downgrade.tradeoff, ...r.downgrade.steps.map((s) => s.note)];
            for (const t of texts) expect(t, `${model.id} ${quality} ${taskType}`).not.toMatch(/NaN|undefined|Infinity|null/);
            expect(r.reason.trim().split(/\.\s+(?=[A-Z])/).length, `${model.id}: ${r.reason}`).toBe(1);
          }
        }
      }
    }
  });

  it("copes with awkward but valid shares and token counts", () => {
    for (const o of [
      { cachedPrefixShare: 1 / 3, batchableShare: 2 / 3, requestsPerMonth: 7 },
      { cachedPrefixShare: 1, avgInputTokens: 0 },
      { cachedPrefixShare: 1, batchableShare: 1, avgInputTokens: 1, avgOutputTokens: 0, requestsPerMonth: 1 },
      { cachedPrefixShare: 0.1 + 0.2, batchableShare: 0.7, requestsPerMonth: 3 },
    ]) {
      for (const [provider, modelId] of [["anthropic", "claude-fable-5-2"], ["openai", "gpt-6.3-astra"], ["mistral", "mistral-large-4"]] as const) {
        checkWaterfall(run({ ...o, provider, modelId }), `${modelId} ${JSON.stringify(o)}`);
      }
    }
  });

  it("reports a model id from another provider as unknown instead of pricing it", () => {
    const w = estimateWorkload({ lines: [qaLine({ provider: "openai", modelId: "claude-haiku-5-5" })] });
    expect(w.lines[0]).toMatchObject({ status: "unknown_model", provider: "openai", modelId: "claude-haiku-5-5" });
  });
});
