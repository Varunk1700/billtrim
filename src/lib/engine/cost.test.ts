import { describe, expect, it } from "vitest";
import type { WorkloadLine } from "../workload/schema";
import {
  COMMITTED_DISCOUNT,
  LEVER_ORDER,
  estimateLine,
  estimateWorkload,
  type LineResult,
} from "./cost";

/** A line with no caching, no batching and a frontier quality bar, so no lever fires by default. */
function line(overrides: Partial<WorkloadLine>): WorkloadLine {
  return {
    id: "line",
    label: "",
    provider: "anthropic",
    modelId: "claude-sonnet-5-5",
    requestsPerMonth: 100_000,
    avgInputTokens: 2_000,
    avgOutputTokens: 500,
    taskType: "chat",
    quality: "frontier",
    cachedPrefixShare: 0,
    batchableShare: 0,
    ...overrides,
  };
}

function ok(result: LineResult) {
  if (result.status !== "ok") throw new Error(`expected a priced line, got ${result.status}`);
  return result;
}

const saving = (r: ReturnType<typeof ok>, lever: (typeof LEVER_ORDER)[number]) =>
  r.levers.find((l) => l.lever === lever)!.saving;

describe("cost engine", () => {
  it("prices the current setup from list prices", () => {
    // 200M input tokens x $2 + 50M output tokens x $10 = $400 + $500
    const r = ok(estimateLine(line({})));
    expect(r.currentMonthly).toBeCloseTo(900, 6);
  });

  it("never double counts: lever savings add up exactly to current minus optimised", () => {
    const workload = {
      lines: [
        line({ id: "a", modelId: "claude-fable-5-2", quality: "good_enough", cachedPrefixShare: 0.6, batchableShare: 0.3 }),
        line({ id: "b", provider: "mistral", modelId: "mistral-large-4", quality: "good_enough", cachedPrefixShare: 0.5, batchableShare: 0.5 }),
        line({ id: "c", provider: "openai", modelId: "gpt-4o", quality: "frontier", cachedPrefixShare: 0.4, batchableShare: 1 }),
        line({ id: "d", provider: "google", modelId: "gemini-4-carbon", quality: "good_enough", taskType: "rag", batchableShare: 0.2 }),
        line({ id: "e", provider: "deepseek", modelId: "deepseek-v4-pro", quality: "good_enough", cachedPrefixShare: 0.7 }),
        line({ id: "f", provider: "together", modelId: "moonshotai/Kimi-K3.1-Pro", quality: "good_enough", taskType: "classification", cachedPrefixShare: 0.3 }),
      ],
    };
    const result = estimateWorkload(workload);

    for (const l of result.lines.map(ok)) {
      const total = l.levers.reduce((sum, x) => sum + x.saving, 0);
      expect(total).toBeCloseTo(l.currentMonthly - l.optimisedMonthly, 9);
      for (const x of l.levers) expect(x.saving).toBeGreaterThanOrEqual(0);
      expect(l.levers.map((x) => x.lever)).toEqual([...LEVER_ORDER]);
    }
    const leverSum = result.leverTotals.reduce((sum, x) => sum + x.saving, 0);
    expect(leverSum).toBeCloseTo(result.monthlySaving, 9);
    expect(result.annualSaving).toBeCloseTo(result.monthlySaving * 12, 9);
  });

  it("only downgrades to models that meet the quality bar", () => {
    const astra = line({ provider: "openai", modelId: "gpt-6.3-astra" });
    expect(ok(estimateLine({ ...astra, quality: "frontier" })).finalModel.id).toBe("gpt-6.2-sol");
    // Walks down one role at a time: Terra (mid) passes, then Luna (small) passes.
    expect(ok(estimateLine({ ...astra, quality: "good_enough" })).finalModel.id).toBe("gpt-6-luna");
    // DeepSeek Flash scores higher than V4 Pro and is cheaper, so V4 Pro users move to it.
    const pro = line({ provider: "deepseek", modelId: "deepseek-v4-pro", quality: "good_enough" });
    expect(ok(estimateLine(pro)).finalModel.id).toBe("deepseek-flash");
    // A frontier line on the cheapest frontier model has nowhere to go.
    expect(saving(ok(estimateLine(line({}))), "downgrade")).toBe(0);
  });

  it("uses real cache prices, including Anthropic's cache-write charge", () => {
    const r = ok(estimateLine(line({ cachedPrefixShare: 0.5 })));
    // 1,000-token prefix. 8,640 cache writes a month (one per 5 minutes) at $2.50,
    // 91,360 cache reads at $0.10, 1,000 fresh input tokens at $2 and 500 output at $10.
    const cached = (100_000 * (1_000 * 2 + 500 * 10) + 8_640 * 1_000 * 2.5 + 91_360 * 1_000 * 0.1) / 1e6;
    expect(saving(r, "caching")).toBeCloseTo(900 - cached, 6);
  });

  it("skips caching when cache writes would cost more than they save", () => {
    // 1,000 requests a month: every request is a cache write at 1.25x the input price.
    const r = ok(estimateLine(line({ requestsPerMonth: 1_000, cachedPrefixShare: 0.5 })));
    const caching = r.levers.find((l) => l.lever === "caching")!;
    expect(caching).toEqual({ lever: "caching", saving: 0, applied: false });
  });

  it("gives no caching or batch saving where the provider already caches or has no batch API", () => {
    const r = ok(
      estimateLine(line({ provider: "deepseek", modelId: "deepseek-flash", quality: "good_enough", cachedPrefixShare: 0.5, batchableShare: 1 })),
    );
    expect(saving(r, "caching")).toBe(0); // DeepSeek caches automatically, so it's already in the current cost
    expect(saving(r, "batch")).toBe(0); // DeepSeek has no batch API
  });

  it("halves the cost of batchable requests where Batch is offered", () => {
    const r = ok(estimateLine(line({ batchableShare: 1 })));
    expect(saving(r, "batch")).toBeCloseTo(450, 6);
  });

  it("counts routing only when evidence about the simple requests backs the small model", () => {
    // Agentic: the downgrade stops at Sonnet 5.5. Nothing measures Haiku 5.5 on simple
    // agentic steps, so routing to it is shown as uncertain and not counted.
    const fable = line({ modelId: "claude-fable-5-2", quality: "good_enough", taskType: "agentic" });
    const r = ok(estimateLine(fable));
    expect(r.finalModel.id).toBe("claude-sonnet-5-5");
    expect(r.routing).toBeNull();
    expect(saving(r, "routing")).toBe(0);
    expect(r.routingDecision).toMatchObject({ outcome: "unverified", counted: false, confidence: "uncertain", model: expect.objectContaining({ id: "claude-haiku-5-5" }) });
    // No small model is frontier, so frontier lines are never routed.
    const frontier = ok(estimateLine({ ...fable, quality: "frontier" }));
    expect(frontier.routing).toBeNull();
    expect(frontier.routingDecision.outcome).toBe("quality_below_requirement");
    // Ministral 3 8B is in the "cheapest" tier, so a "good enough" Mistral line isn't routed to it.
    const large = ok(estimateLine(line({ provider: "mistral", modelId: "mistral-large-4", quality: "good_enough" })));
    expect(large.routing).toBeNull();
    // On a "cheapest" code line Ministral 3 8B meets the tier, but nothing measures it on simple
    // code edits, so the possible saving is shown and not counted.
    const cheapest = ok(estimateLine(line({ provider: "mistral", modelId: "mistral-large-4", quality: "cheapest", taskType: "code" })));
    expect(cheapest.finalModel.id).toBe("mistral-large-4");
    expect(cheapest.routing).toBeNull();
    expect(cheapest.routingDecision.model!.id).toBe("ministral-3-8b");
    expect(cheapest.routingDecision.potential!.routingStepSaving).toBeGreaterThan(0);
  });

  it("applies the committed-use discount last, to what is left", () => {
    const r = ok(estimateLine(line({ cachedPrefixShare: 0.5, batchableShare: 0.5 })));
    const beforeCommit = r.optimisedMonthly + saving(r, "committed");
    expect(saving(r, "committed")).toBeCloseTo(beforeCommit * COMMITTED_DISCOUNT, 9);
  });

  it("explains each line in one sentence", () => {
    const r = ok(estimateLine(line({ provider: "deepseek", modelId: "deepseek-v4-pro", quality: "good_enough" })));
    expect(r.reason).toMatch(/^Switch from DeepSeek V4 Pro to DeepSeek V4\.1 Flash/);
    expect(r.reason.split(". ").length).toBe(1);
  });

  it("reports a model it can't price instead of guessing", () => {
    const result = estimateWorkload({ lines: [line({ modelId: "claude-made-up" }), line({ id: "b" })] });
    expect(result.lines[0]).toEqual({
      status: "unknown_model",
      lineId: "line",
      provider: "anthropic",
      modelId: "claude-made-up",
    });
    expect(result.currentMonthly).toBeCloseTo(900, 6);
  });
});
