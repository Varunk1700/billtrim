import { describe, expect, it } from "vitest";
import { MODELS, getModel } from "../pricing/catalog";
import { TASK_TYPES, QUALITY_REQUIREMENTS, type WorkloadLine } from "../workload/schema";
import { compareModels } from "./compare";
import { estimateLine, listPriceCost } from "./cost";
import { TIER_RANK, taskEvidence } from "./downgrade";

const line = (over: Partial<WorkloadLine>): WorkloadLine => ({
  id: "l1",
  label: "",
  provider: "anthropic",
  modelId: "claude-fable-5-2",
  requestsPerMonth: 100_000,
  avgInputTokens: 2000,
  avgOutputTokens: 500,
  taskType: "rag",
  quality: "good_enough",
  cachedPrefixShare: 0,
  batchableShare: 0,
  ...over,
});

function compare(l: WorkloadLine) {
  const r = estimateLine(l);
  if (r.status !== "ok") throw new Error("unknown model");
  return { r, c: compareModels(l, r.currentModel, r.finalModel, r.downgrade) };
}

describe("top-3 model comparison", () => {
  it("prices the current model and each option at list price for the whole line", () => {
    const { c } = compare(line({}));
    // Fable 5.2: 100k x (2000 x $8 + 500 x $40) / 1M = $3,600 a month.
    expect(c.current.monthlyCost).toBeCloseTo(3600, 6);
    // Haiku 5.5: 100k x (2000 x $0.10 + 500 x $0.50) / 1M = $45.
    expect(c.options[0]).toMatchObject({ monthlyCost: 45, recommended: true });
    expect(c.options[0].model.id).toBe("claude-haiku-5-5");
    expect(c.options[0].changeVsCurrent).toBeCloseTo(45 / 3600 - 1, 9);
    expect(c.options[0].tradeoff).toBe(
      "Good enough tier, 99% cheaper at list price. AA-LCR: 82.7% vs 83.3% for Claude Fable 5.2. Our pick for this line.",
    );
  });

  it("only lists models that meet the quality bar and pass the task check, cheapest first, at most three", () => {
    for (const current of MODELS.filter((m) => m.qualityTier !== null)) {
      for (const taskType of TASK_TYPES) {
        for (const quality of QUALITY_REQUIREMENTS) {
          const l = line({ provider: current.provider, modelId: current.id, taskType, quality });
          const { c } = compare(l);
          expect(c.options.length).toBeLessThanOrEqual(3);
          for (const o of c.options) {
            expect(o.model).not.toBe(current);
            expect(TIER_RANK[o.model.qualityTier!]).toBeGreaterThanOrEqual(TIER_RANK[quality]);
            expect(taskEvidence(taskType, current, o.model).status).not.toBe("too_low");
            expect(o.monthlyCost).toBeCloseTo(listPriceCost(l, o.model), 9);
          }
          const costs = c.options.map((o) => o.monthlyCost);
          expect(costs).toEqual([...costs].sort((a, b) => a - b));
        }
      }
    }
  });

  it("always includes the recommended model when the line changes model", () => {
    for (const current of MODELS.filter((m) => m.qualityTier !== null)) {
      for (const taskType of TASK_TYPES) {
        for (const quality of QUALITY_REQUIREMENTS) {
          const { r, c } = compare(line({ provider: current.provider, modelId: current.id, taskType, quality }));
          if (r.finalModel === r.currentModel) {
            expect(c.options.some((o) => o.recommended)).toBe(false);
          } else {
            expect(c.options.filter((o) => o.recommended).map((o) => o.model)).toEqual([r.finalModel]);
          }
        }
      }
    }
  });

  it("explains why a cheaper option on another provider is not the pick", () => {
    const { c } = compare(line({ provider: "openai", modelId: "gpt-6.3-astra", taskType: "classification", quality: "cheapest" }));
    const ministral = c.options.find((o) => o.model.id === "ministral-3-8b")!;
    expect(ministral.sameProvider).toBe(false);
    expect(ministral.recommended).toBe(false);
    expect(ministral.tradeoff).toContain("Cheaper than our pick, but on another provider");
    expect(c.options.find((o) => o.recommended)!.model.id).toBe("gpt-6-luna");
  });

  it("puts the pick first on a price tie, and marks unverified evidence", () => {
    const { c } = compare(line({ provider: "openai", modelId: "gpt-6.3-astra", taskType: "chat", quality: "frontier" }));
    expect(c.options.map((o) => o.model.id)).toEqual(["gpt-6.2-sol", "claude-sonnet-5-5", "gemini-4-neon"]);
    expect(c.options[0].tradeoff).toContain("Not verified on a chat benchmark");
    expect(c.options[1].tradeoff).toContain("On another provider");
  });

  it("never suggests a model below a frontier bar", () => {
    const { c } = compare(line({ quality: "frontier", taskType: "chat" }));
    expect(c.options.every((o) => o.model.qualityTier === "frontier")).toBe(true);
  });

  it("works for every model in the table, including unrated ones the user starts on", () => {
    for (const m of MODELS) {
      const { c } = compare(line({ provider: m.provider, modelId: m.id }));
      expect(getModel(c.current.model.provider, c.current.model.id)).toBe(m);
      expect(c.options.every((o) => o.model.qualityTier !== null)).toBe(true);
    }
  });
});
