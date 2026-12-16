import { describe, expect, it } from "vitest";
import { ROUTING_SHARE, estimateLine } from "@/lib/engine/cost";
import { MODELS } from "@/lib/pricing/catalog";
import { QUALITY_REQUIREMENTS, TASK_TYPES } from "@/lib/workload/schema";
import { expectMoney, priced, qaLine, saving, usd } from "./helpers";

// Expected models come from the rules the owner set on 15 Dec (walk down one role at a
// time, every candidate checked against the original model, stop at the first failure)
// and from the role, tier and task-score tables in PRICING_SOURCES.md and MODEL_TIERS.md.

const RANK = { cheapest: 0, good_enough: 1, frontier: 2 } as const;
const ROLES = ["flagship", "mid", "small"] as const;
const smallestRole = (roles: readonly string[]) => [...ROLES].reverse().find((r) => roles.includes(r))!;
const run = (o: Parameters<typeof qaLine>[0]) => priced(estimateLine(qaLine(o)));

describe("QA: downgrade", () => {
  it("Fable 5.2, good enough, RAG: Sonnet 5.5 passes (82.7 vs 83.3), then Haiku 5.5 passes (82.7), so Haiku", () => {
    const r = run({ modelId: "claude-fable-5-2", taskType: "rag" });
    expect(r.finalModel.id).toBe("claude-haiku-5-5");
    expect(r.downgrade.steps.map((s) => [s.role, s.result])).toEqual([["mid", "accepted"], ["small", "accepted"]]);
    expect(r.downgrade.confidence).toBe("supported");
    // The downgrade lever saves the full list-price gap: $3,600 - $45.
    expectMoney(saving(r, "downgrade"), 3_600 - 45);
  });

  it("Fable 5.2, good enough, code: stops at Sonnet 5.5 because Haiku is 13.9 points below Fable", () => {
    const r = run({ modelId: "claude-fable-5-2", taskType: "code" });
    expect(r.finalModel.id).toBe("claude-sonnet-5-5");
    expect(r.downgrade.finalRole).toBe("mid");
  });

  it("keeps the flagship when the mid role fails (Mistral Large 4, code: Small 4 scores 0.0 vs 15.0)", () => {
    const r = run({ provider: "mistral", modelId: "mistral-large-4", quality: "cheapest", taskType: "code" });
    expect(r.finalModel.id).toBe("mistral-large-4");
    expect(saving(r, "downgrade")).toBe(0);
    expect(r.downgrade.steps.map((s) => s.role)).toEqual(["mid"]);
  });

  it("never recommends a cheaper model just because it is cheaper (Mistral Large 4, good enough)", () => {
    // Small 4 and Ministral 3 8B are both far cheaper but in the "cheapest" tier.
    const r = run({ provider: "mistral", modelId: "mistral-large-4" });
    expect(r.finalModel.id).toBe("mistral-large-4");
    expect(r.downgrade.outcome).toBe("keep_quality_below_requirement");
  });

  it("never downgrades a model whose role is small", () => {
    for (const model of MODELS.filter((x) => smallestRole(x.roles) === "small")) {
      for (const quality of QUALITY_REQUIREMENTS) {
        const r = run({ provider: model.provider, modelId: model.id, quality });
        expect(r.finalModel.id, model.id).toBe(model.id);
        expect(saving(r, "downgrade"), model.id).toBe(0);
      }
    }
  });

  it("picks the cheaper passing mid model (Terra over Sol) and continues to Luna on a good-enough chat line", () => {
    const r = run({ provider: "openai", modelId: "gpt-6.3-astra" });
    expect(r.downgrade.steps[0].model!.id).toBe("gpt-6.1-terra");
    expect(r.finalModel.id).toBe("gpt-6-luna");
  });

  it("blocks a candidate that is too weak at the task (Sonnet 5.5 to Haiku 5.5 on agentic: 35.4 vs 71.8)", () => {
    const r = run({ modelId: "claude-sonnet-5-5", taskType: "agentic" });
    expect(r.finalModel.id).toBe("claude-sonnet-5-5");
  });

  it("labels a switch uncertain when a score is missing (Kimi K3.1 Pro to GLM-5.3) or the task has no benchmark", () => {
    const kimi = run({ provider: "together", modelId: "moonshotai/Kimi-K3.1-Pro", taskType: "code" });
    expect(kimi.finalModel.id).toBe("zai-org/GLM-5.3");
    expect(kimi.downgrade.confidence).toBe("uncertain");
    const legacy = run({ provider: "openai", modelId: "gpt-4o", quality: "frontier" });
    expect(legacy.finalModel.id).toBe("gpt-6.2-sol");
    expect(legacy.downgrade.confidence).toBe("uncertain");
  });

  it("compares models on long-context prices when the prompt is long (Sonnet to Haiku at 150K tokens)", () => {
    // Sonnet: 1,000 x (150,000 x $2 + 1,000 x $10) = $310. Haiku above 100K: 1,000 x (150,000 x $0.50 + 1,000 x $2.50) = $77.50.
    const r = run({ modelId: "claude-sonnet-5-5", taskType: "rag", requestsPerMonth: 1_000, avgInputTokens: 150_000, avgOutputTokens: 1_000 });
    expect(r.finalModel.id).toBe("claude-haiku-5-5");
    expectMoney(saving(r, "downgrade"), 310 - 77.5);
  });

  it("across every model, quality and task: same provider, tiered, quality met, consecutive roles, cheaper", () => {
    for (const model of MODELS) {
      for (const quality of QUALITY_REQUIREMENTS) {
        for (const taskType of TASK_TYPES) {
          const r = run({ provider: model.provider, modelId: model.id, quality, taskType });
          const label = `${model.id} ${quality} ${taskType}`;
          const d = r.downgrade;
          const start = ROLES.indexOf(smallestRole(model.roles)) + 1;
          expect(d.steps.map((s) => s.role), label).toEqual(ROLES.slice(start, start + d.steps.length));
          if (!d.target) {
            expect(r.finalModel.id, label).toBe(model.id);
            continue;
          }
          expect(d.target.provider, label).toBe(model.provider);
          expect(d.target.qualityTier, label).not.toBeNull();
          expect(RANK[d.target.qualityTier!], label).toBeGreaterThanOrEqual(RANK[quality]);
          expect(["supported", "uncertain"], label).toContain(d.confidence);
          expect(saving(r, "downgrade"), label).toBeGreaterThan(0);
        }
      }
    }
  });
});

describe("QA: routing", () => {
  it("uses the documented routing split (ARCHITECTURE.md)", () => {
    expect(ROUTING_SHARE).toEqual({ chat: 0.3, classification: 0.4, summarisation: 0.3, code: 0.15, rag: 0.25, agentic: 0.1 });
    // No task routes everything: the split is a fixed assumption, so "full routing" is not offered.
    for (const share of Object.values(ROUTING_SHARE)) expect(share > 0 && share < 1).toBe(true);
  });

  it("does not route agentic requests to Haiku 5.5, which fails the agentic check (35.4 vs 76.4 for Fable)", () => {
    // Rule set on 15 Dec: routing uses the same task check as the downgrade. After the downgrade
    // the line is Sonnet 5.5 at $900; with no routing, only the 20% committed discount follows: $720.
    const r = run({ modelId: "claude-fable-5-2", taskType: "agentic" });
    expect(r.routing).toBeNull();
    expect(saving(r, "routing")).toBe(0);
    expectMoney(r.optimisedMonthly, 720);
  });

  it("shows, but does not count, routing 15% of a cheapest-tier Mistral code line to Ministral 3 8B", () => {
    // Rule set on 16 Dec: routing is only counted when a benchmark of the simple requests backs the
    // small model. None measures Ministral 3 8B on simple code edits, so the saving is a potential one.
    // Large 4: 100k x (2,000 x $0.70 + 500 x $2.10) = $245. 85% stays = $208.25; 15k on Ministral 8B = 15k x 2,500 x $0.15 / 1M = $5.625.
    const r = run({ provider: "mistral", modelId: "mistral-large-4", quality: "cheapest", taskType: "code" });
    expect(r.routing).toBeNull();
    expect(saving(r, "routing")).toBe(0);
    expect(r.routingDecision.share).toBe(0.15);
    expectMoney(r.routingDecision.potential!.routingStepSaving, 245 - (208.25 + usd(15_000, 2_000, 0.15, 500, 0.15)));
    // Against the headline: 80% of that, after the 20% committed discount = $24.90.
    expectMoney(r.routingDecision.potential!.optimisedMonthlyReduction, 31.125 * 0.8);
    expectMoney(r.optimisedMonthly, 245 * 0.8);
  });

  it("never routes to a small model below the line's quality bar", () => {
    for (const model of MODELS) {
      for (const quality of QUALITY_REQUIREMENTS) {
        for (const taskType of TASK_TYPES) {
          const r = run({ provider: model.provider, modelId: model.id, quality, taskType });
          if (!r.routing) continue;
          const label = `${model.id} ${quality} ${taskType}`;
          expect(r.routing.model.provider, label).toBe(model.provider);
          expect(r.routing.model.roles, label).toContain("small");
          expect(RANK[r.routing.model.qualityTier!], label).toBeGreaterThanOrEqual(RANK[quality]);
          expect(r.routing.share, label).toBe(ROUTING_SHARE[taskType]);
        }
      }
    }
  });

  it("never routes a must-stay-frontier line, or a line already on a small model", () => {
    for (const model of MODELS) {
      expect(run({ provider: model.provider, modelId: model.id, quality: "frontier" }).routing, model.id).toBeNull();
    }
    expect(run({ modelId: "claude-haiku-5-5" }).routing).toBeNull();
    // Mistral and Google "good enough" lines: their small models are "cheapest", so no routing.
    expect(run({ provider: "mistral", modelId: "mistral-large-4" }).routing).toBeNull();
    expect(run({ provider: "google", modelId: "gemini-4-carbon", taskType: "code" }).routing).toBeNull();
  });

  it("never increases the cost, whatever the prefix and batch mix", () => {
    for (const model of MODELS) {
      for (const taskType of TASK_TYPES) {
        for (const [cachedPrefixShare, batchableShare] of [[0, 0], [0.8, 0], [0, 1], [0.5, 0.5]]) {
          const r = run({ provider: model.provider, modelId: model.id, quality: "cheapest", taskType, cachedPrefixShare, batchableShare });
          const routing = r.levers.find((l) => l.lever === "routing")!;
          expect(routing.saving, model.id).toBeGreaterThanOrEqual(0);
          expect(routing.applied, model.id).toBe(routing.saving > 0);
        }
      }
    }
  });
});
