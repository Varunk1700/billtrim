import { describe, expect, it } from "vitest";
import { estimateLine, estimateWorkload } from "@/lib/engine/cost";
import { expectMoney, priced, qaLine, saving, usd } from "./helpers";

// Current cost = requests x (input tokens x input price + output tokens x output price) / 1M,
// at list price, with no opt-in caching and no batch (ARCHITECTURE.md, "Current setup").

describe("QA: current monthly cost, worked out by hand", () => {
  it.each([
    // [label, line, expected]
    ["GPT-6.2 Sol: 250k x (1,200 x $2 + 300 x $10)", { provider: "openai", modelId: "gpt-6.2-sol", requestsPerMonth: 250_000, avgInputTokens: 1_200, avgOutputTokens: 300 }, 1_350],
    ["DeepSeek V4 Pro (peak): 1M x (1,000 x $1.32 + 200 x $3.96)", { provider: "deepseek", modelId: "deepseek-v4-pro", requestsPerMonth: 1_000_000, avgInputTokens: 1_000, avgOutputTokens: 200 }, 2_112],
    ["Qwen3.5 9B: 10k x (500 x $0.17 + 100 x $0.25)", { provider: "together", modelId: "Qwen/Qwen3.5-9B", requestsPerMonth: 10_000, avgInputTokens: 500, avgOutputTokens: 100 }, 1.1],
    ["Gemini 4 Carbon: 20k x (3,000 x $4 + 800 x $20)", { provider: "google", modelId: "gemini-4-carbon", requestsPerMonth: 20_000, avgInputTokens: 3_000, avgOutputTokens: 800 }, 560],
    ["Kimi K3.1 Pro: 5k x (10,000 x $2 + 2,000 x $10)", { provider: "together", modelId: "moonshotai/Kimi-K3.1-Pro", requestsPerMonth: 5_000, avgInputTokens: 10_000, avgOutputTokens: 2_000 }, 200],
    ["Mistral Large 4: 1k x (1,000 x $0.70 + 1,000 x $2.10)", { provider: "mistral", modelId: "mistral-large-4", requestsPerMonth: 1_000, avgInputTokens: 1_000, avgOutputTokens: 1_000 }, 2.8],
    ["Claude Fable 5.2: 100k x (2,000 x $8 + 500 x $40)", { modelId: "claude-fable-5-2" }, 3_600],
    ["Ministral 3 3B, one tiny request: 1 x (1 x $0.10 + 1 x $0.10)", { provider: "mistral", modelId: "ministral-3-3b", requestsPerMonth: 1, avgInputTokens: 1, avgOutputTokens: 1 }, 2e-7],
  ] as const)("%s", (_, overrides, expected) => {
    expectMoney(priced(estimateLine(qaLine(overrides))).currentMonthly, expected);
  });

  it("ignores the repeated prefix in the current cost for opt-in caching providers", () => {
    // Mistral and Anthropic cache only if the team opts in, so the baseline has no cache discount.
    expectMoney(
      priced(estimateLine(qaLine({ provider: "mistral", modelId: "mistral-large-4", requestsPerMonth: 1_000, avgInputTokens: 1_000, avgOutputTokens: 1_000, cachedPrefixShare: 0.5 }))).currentMonthly,
      2.8,
    );
    expectMoney(priced(estimateLine(qaLine({ cachedPrefixShare: 0.9 }))).currentMonthly, usd(100_000, 2_000, 0.1, 500, 0.5));
  });

  it("handles output-only and input-only traffic", () => {
    expectMoney(priced(estimateLine(qaLine({ modelId: "claude-fable-5-2", requestsPerMonth: 1_000, avgInputTokens: 0, avgOutputTokens: 1_000 }))).currentMonthly, 40);
    expectMoney(priced(estimateLine(qaLine({ modelId: "claude-fable-5-2", requestsPerMonth: 1_000, avgInputTokens: 1_000, avgOutputTokens: 0 }))).currentMonthly, 8);
  });

  it("returns exactly zero, with no lever savings, for zero requests or zero tokens", () => {
    for (const overrides of [{ requestsPerMonth: 0 }, { avgInputTokens: 0, avgOutputTokens: 0 }]) {
      for (const modelId of ["claude-fable-5-2", "claude-haiku-5-5"]) {
        const r = priced(estimateLine(qaLine({ ...overrides, modelId, cachedPrefixShare: 1, batchableShare: 1 })));
        expect(r.currentMonthly).toBe(0);
        expect(r.optimisedMonthly).toBe(0);
        for (const l of r.levers) expect(l.saving, l.lever).toBe(0);
      }
    }
  });

  it("stays exact at the largest values the schema allows", () => {
    // 10B requests x (2M x $8 + 2M x $40) / 1M = 10B x $96 = $960B. Fable has no long-context surcharge.
    const r = priced(estimateLine(qaLine({ modelId: "claude-fable-5-2", quality: "frontier", taskType: "code", requestsPerMonth: 10_000_000_000, avgInputTokens: 2_000_000, avgOutputTokens: 2_000_000 })));
    expectMoney(r.currentMonthly, 9.6e11);
    expect(Number.isFinite(r.optimisedMonthly)).toBe(true);
  });

  it("does not round: tiny costs survive and small amounts add up exactly", () => {
    const tiny = priced(estimateLine(qaLine({ provider: "mistral", modelId: "ministral-3-3b", requestsPerMonth: 1, avgInputTokens: 1, avgOutputTokens: 1 })));
    expect(tiny.currentMonthly).toBeCloseTo(2e-7, 15);
    // Three lines of exactly $0.10 each (1,000 x (500 x $0.10 + 500 x $0.10)).
    const line = (id: string) => qaLine({ id, provider: "mistral", modelId: "ministral-3-3b", requestsPerMonth: 1_000, avgInputTokens: 500, avgOutputTokens: 500 });
    const w = estimateWorkload({ lines: [line("a"), line("b"), line("c")] });
    expect(w.currentMonthly).toBeCloseTo(0.3, 12);
  });
});

describe("QA: long-context pricing", () => {
  it("charges Haiku 5.5's long-context rate on the whole request only above 100K input tokens", () => {
    const at = priced(estimateLine(qaLine({ requestsPerMonth: 1, avgInputTokens: 100_000, avgOutputTokens: 0 })));
    expectMoney(at.currentMonthly, 0.01); // 100,000 x $0.10
    const above = priced(estimateLine(qaLine({ requestsPerMonth: 1, avgInputTokens: 100_001, avgOutputTokens: 1_000 })));
    expectMoney(above.currentMonthly, (100_001 * 0.5 + 1_000 * 2.5) / 1e6);
  });

  it("charges GPT-6.3 Astra's long-context rate above 272K input tokens", () => {
    const line = (input: number) => qaLine({ provider: "openai", modelId: "gpt-6.3-astra", quality: "frontier", requestsPerMonth: 1, avgInputTokens: input, avgOutputTokens: 1_000 });
    expectMoney(priced(estimateLine(line(272_000))).currentMonthly, (272_000 * 8 + 1_000 * 40) / 1e6);
    expectMoney(priced(estimateLine(line(272_001))).currentMonthly, (272_001 * 16 + 1_000 * 60) / 1e6);
  });

  it("uses the long-context Batch rate for Gemini 3.1 Pro above 200K", () => {
    // gemini-3.1-pro-preview is untiered, flagship; a frontier line can't downgrade from it.
    const r = priced(estimateLine(qaLine({ provider: "google", modelId: "gemini-3.1-pro-preview", quality: "frontier", requestsPerMonth: 10, avgInputTokens: 200_001, avgOutputTokens: 1_000, batchableShare: 1 })));
    expectMoney(r.currentMonthly, usd(10, 200_001, 4, 1_000, 18));
    expectMoney(saving(r, "batch"), usd(10, 200_001, 4, 1_000, 18) - usd(10, 200_001, 2, 1_000, 9));
  });
});

describe("QA: totals across lines", () => {
  it("adds up the lines, ignores unknown models, and annualises the monthly saving", () => {
    const lines = [
      qaLine({ id: "sol", provider: "openai", modelId: "gpt-6.2-sol", requestsPerMonth: 250_000, avgInputTokens: 1_200, avgOutputTokens: 300 }),
      qaLine({ id: "qwen", provider: "together", modelId: "Qwen/Qwen3.5-9B", requestsPerMonth: 10_000, avgInputTokens: 500, avgOutputTokens: 100 }),
      qaLine({ id: "ghost", provider: "openai", modelId: "gpt-9-imaginary" }),
      qaLine({ id: "kimi", provider: "together", modelId: "moonshotai/Kimi-K3.1-Pro", requestsPerMonth: 5_000, avgInputTokens: 10_000, avgOutputTokens: 2_000 }),
    ];
    const w = estimateWorkload({ lines });
    expectMoney(w.currentMonthly, 1_350 + 1.1 + 200);
    expect(w.lines.find((l) => l.lineId === "ghost")!.status).toBe("unknown_model");
    const optimised = w.lines.filter((l) => l.status === "ok").reduce((s, l) => s + priced(l).optimisedMonthly, 0);
    expectMoney(w.optimisedMonthly, optimised);
    expectMoney(w.monthlySaving, w.currentMonthly - w.optimisedMonthly);
    expectMoney(w.annualSaving, 12 * w.monthlySaving);
  });

  it("returns zeros, not NaN, when no line can be priced", () => {
    const w = estimateWorkload({ lines: [qaLine({ modelId: "nope" }), qaLine({ id: "b", provider: "openai", modelId: "claude-fable-5-2" })] });
    expect([w.currentMonthly, w.optimisedMonthly, w.monthlySaving, w.annualSaving]).toEqual([0, 0, 0, 0]);
    for (const t of w.leverTotals) expect(t.saving).toBe(0);
  });

  it("gives 20 identical lines exactly 20 times the cost of one", () => {
    const one = estimateWorkload({ lines: [qaLine({ modelId: "claude-fable-5-2", cachedPrefixShare: 0.4, batchableShare: 0.3 })] });
    const many = estimateWorkload({ lines: Array.from({ length: 20 }, (_, i) => qaLine({ id: `l${i}`, modelId: "claude-fable-5-2", cachedPrefixShare: 0.4, batchableShare: 0.3 })) });
    expectMoney(many.currentMonthly, 20 * one.currentMonthly);
    expectMoney(many.optimisedMonthly, 20 * one.optimisedMonthly);
  });
});
