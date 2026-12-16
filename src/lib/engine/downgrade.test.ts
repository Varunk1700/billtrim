import { describe, expect, it } from "vitest";
import { MODELS, ROLE_ORDER, getModel, roleOf, type ModelPricing } from "../pricing/catalog";
import { taskScore } from "../pricing/benchmarks";
import { QUALITY_REQUIREMENTS, TASK_TYPES, type WorkloadLine } from "../workload/schema";
import { downgradeFor, estimateLine, estimateWorkload, listPriceCost } from "./cost";
import { TIER_RANK, chooseDowngrade } from "./downgrade";

function line(overrides: Partial<WorkloadLine>): WorkloadLine {
  return {
    id: "line",
    label: "",
    provider: "anthropic",
    modelId: "claude-fable-5-2",
    requestsPerMonth: 100_000,
    avgInputTokens: 2_000,
    avgOutputTokens: 500,
    taskType: "chat",
    quality: "good_enough",
    cachedPrefixShare: 0,
    batchableShare: 0,
    ...overrides,
  };
}

const model = (provider: ModelPricing["provider"], id: string) => getModel(provider, id)!;
const decide = (overrides: Partial<WorkloadLine>) => {
  const l = line(overrides);
  return downgradeFor(l, model(l.provider, l.modelId));
};
const results = (d: ReturnType<typeof decide>) => d.steps.map((s) => `${s.role}:${s.result}:${s.model?.id ?? "-"}`);

/** A made-up model based on a real one, for catalogues the real data can't produce. */
function fake(base: ModelPricing, changes: Partial<ModelPricing>): ModelPricing {
  return { ...base, ...changes };
}

describe("iterative one-role-step downgrade", () => {
  it("recommends the small model when both the mid and the small model pass", () => {
    // RAG on Fable 5.2 (AA-LCR 83.3): Sonnet 5.5 scores 82.7, Haiku 5.5 scores 82.7.
    const d = decide({ taskType: "rag" });
    expect(results(d)).toEqual(["mid:accepted:claude-sonnet-5-5", "small:accepted:claude-haiku-5-5"]);
    expect(d.target!.id).toBe("claude-haiku-5-5");
    expect(d.finalRole).toBe("small");
    expect(d.confidence).toBe("supported");
  });

  it("recommends the mid model when the mid model passes but the small one fails", () => {
    // Agentic on Fable 5.2 (AutomationBench 76.4): Sonnet 71.8 passes, Haiku 35.4 fails.
    const d = decide({ taskType: "agentic" });
    expect(results(d)).toEqual(["mid:accepted:claude-sonnet-5-5", "small:task_score_too_low:claude-haiku-5-5"]);
    expect(d.target!.id).toBe("claude-sonnet-5-5");
    expect(d.tradeoff).toContain("It goes no further than the mid role.");
  });

  it("keeps the original flagship when the mid model fails", () => {
    // Task fail: Mistral Small 4 scores 0.0 vs 15.0 for Large 4 on FrontierCode-AA 2.0.
    const code = decide({ provider: "mistral", modelId: "mistral-large-4", quality: "cheapest", taskType: "code" });
    expect(code.outcome).toBe("keep_task_score_too_low");
    expect(code.target).toBeNull();
    expect(results(code)).toEqual(["mid:task_score_too_low:mistral-small-4"]);
    // Quality fail: Carbon's mid models are "good enough", not frontier.
    const carbon = decide({ provider: "google", modelId: "gemini-4-carbon", quality: "frontier" });
    expect(carbon.outcome).toBe("keep_quality_below_requirement");
    expect(carbon.steps).toHaveLength(1);
  });

  it("never skips an intermediate role, even when the small model would pass", () => {
    const fable = model("anthropic", "claude-fable-5-2");
    const haiku = model("anthropic", "claude-haiku-5-5");
    // The only mid model is below the quality bar; Haiku would pass on its own.
    const weakMid = fake(model("anthropic", "claude-sonnet-5-5"), { id: "weak-mid", qualityTier: "cheapest" });
    const l = line({ taskType: "rag" });
    const d = chooseDowngrade(l, fable, (m) => listPriceCost(l, m), [fable, weakMid, haiku]);
    expect(d.outcome).toBe("keep_quality_below_requirement");
    expect(d.target).toBeNull();
    expect(d.steps.map((s) => s.role)).toEqual(["mid"]); // small was never looked at
  });

  it("compares every candidate with the original model, so small drops can't add up", () => {
    // Code: Fable 48.8 -> Sonnet 41.9 (-6.9, passes) -> Haiku 34.9. Haiku is only 7.0
    // below Sonnet, but 13.9 below Fable, so it fails.
    const d = decide({ taskType: "code" });
    expect(d.target!.id).toBe("claude-sonnet-5-5");
    const small = d.steps[1];
    expect(small.result).toBe("task_score_too_low");
    expect(small.evidence).toMatchObject({ currentScore: 48.8, candidateScore: 34.9 });
  });

  it("never recommends a model below the quality bar or reached by skipping a role, for any model, tier or task", () => {
    for (const original of MODELS) {
      for (const quality of QUALITY_REQUIREMENTS) {
        for (const taskType of TASK_TYPES) {
          const l = line({ provider: original.provider, modelId: original.id, quality, taskType });
          const d = downgradeFor(l, original);
          const label = `${original.id} ${quality} ${taskType}`;
          // The walk visits consecutive roles, starting one below the original.
          const start = ROLE_ORDER.indexOf(roleOf(original)) + 1;
          expect(d.steps.map((s) => s.role), label).toEqual(ROLE_ORDER.slice(start, start + d.steps.length));
          // Only the last step may have failed.
          d.steps.slice(0, -1).forEach((s) => expect(s.result, label).toBe("accepted"));
          for (const s of d.steps.filter((x) => x.result === "accepted")) {
            expect(TIER_RANK[s.model!.qualityTier!], label).toBeGreaterThanOrEqual(TIER_RANK[quality]);
            expect(s.evidence!.status, label).not.toBe("too_low");
          }
          if (!d.target) continue;
          expect(TIER_RANK[d.target.qualityTier!], label).toBeGreaterThanOrEqual(TIER_RANK[quality]);
          expect(d.steps.some((s) => s.result === "accepted" && s.model === d.target), label).toBe(true);
          expect(listPriceCost(l, d.target), label).toBeLessThan(listPriceCost(l, original));
        }
      }
    }
  });

  it("never downgrades a small model", () => {
    for (const [provider, id] of [
      ["anthropic", "claude-haiku-5-5"],
      ["openai", "gpt-4o-mini"],
      ["deepseek", "deepseek-flash"], // mid and small: its smaller role counts
    ] as const) {
      const d = decide({ provider, modelId: id, quality: "cheapest" });
      expect(d.outcome, id).toBe("keep_smallest_role");
      expect(d.steps).toEqual([]);
    }
  });

  it("picks the cheapest passing model at each role", () => {
    // Chat, "good enough": OpenAI's mid role has Terra ($1/$5) and Sol ($2/$10). Terra is
    // cheaper, then Luna passes too.
    const chat = decide({ provider: "openai", modelId: "gpt-6.3-astra" });
    expect(results(chat)).toEqual(["mid:accepted:gpt-6.1-terra", "small:accepted:gpt-6-luna"]);
    // Agentic: Terra fails (60.2 vs 76.2), so Sol is the cheapest that passes; Luna fails.
    const agentic = decide({ provider: "openai", modelId: "gpt-6.3-astra", taskType: "agentic" });
    expect(results(agentic)).toEqual(["mid:accepted:gpt-6.2-sol", "small:task_score_too_low:gpt-6-luna"]);
    // Frontier: only Sol, and no small model is frontier.
    const frontier = decide({ provider: "openai", modelId: "gpt-6.3-astra", quality: "frontier" });
    expect(frontier.target!.id).toBe("gpt-6.2-sol");
    // Hydrogen and 3.8 Flash cost the same; Hydrogen has benchmark evidence, so it wins.
    expect(decide({ provider: "google", modelId: "gemini-4-carbon", taskType: "code" }).target!.id).toBe("gemini-4-hydrogen");
  });

  it("chooses by price among several passing models, skipping a cheaper one that fails", () => {
    const base = model("anthropic", "claude-sonnet-5-5");
    const make = (id: string, inputPerM: number, qualityTier: ModelPricing["qualityTier"]) =>
      fake(base, { id, name: id, roles: ["mid"], qualityTier, standard: { ...base.standard, inputPerM, outputPerM: inputPerM * 5 } });
    const flagship = fake(make("big", 10, "frontier"), { roles: ["flagship"] });
    const catalog = [flagship, make("too-weak", 0.5, "cheapest"), make("dear", 3, "good_enough"), make("cheap", 1, "frontier")];
    const l = line({ modelId: "big" });
    expect(chooseDowngrade(l, flagship, (m) => listPriceCost(l, m), catalog).target!.id).toBe("cheap");
  });

  it("blocks a switch when the candidate scores too low on the line's task", () => {
    const agentic = decide({ modelId: "claude-sonnet-5-5", taskType: "agentic" });
    expect(agentic.outcome).toBe("keep_task_score_too_low");
    expect(agentic.evidence).toMatchObject({ currentScore: 71.8, candidateScore: 35.4, status: "too_low" });
    const rag = decide({ modelId: "claude-sonnet-5-5", taskType: "rag" });
    expect(rag.target!.id).toBe("claude-haiku-5-5");
    expect(rag.tradeoff).toBe(
      "On AA-LCR, the rag benchmark, Claude Haiku 5.5 scores 82.7% vs 82.7% for Claude Sonnet 5.5 (0.0 points higher).",
    );
  });

  it("labels a result uncertain when benchmark evidence is missing, without changing the saving", () => {
    // GLM-5.3 has no Artificial Analysis scores; Qwen3.5 9B is below a "good enough" bar.
    const kimi = line({ provider: "together", modelId: "moonshotai/Kimi-K3.1-Pro", taskType: "code" });
    const d = downgradeFor(kimi, model("together", "moonshotai/Kimi-K3.1-Pro"));
    expect(d.target!.id).toBe("zai-org/GLM-5.3");
    expect(d.confidence).toBe("uncertain");
    expect(d.evidence).toMatchObject({ status: "missing_score", currentScore: 25.5, candidateScore: null });
    expect(d.tradeoff).toMatch(/^Not verified for code: GLM-5\.3 has no published FrontierCode-AA 2\.0 score/);

    const r = estimateLine(kimi);
    if (r.status !== "ok") throw new Error("expected a priced line");
    const downgradeSaving = r.levers.find((x) => x.lever === "downgrade")!.saving;
    expect(downgradeSaving).toBeCloseTo(listPriceCost(kimi, r.currentModel) - listPriceCost(kimi, d.target!), 9);
    expect(r.reason).toContain("not verified on a code benchmark");

    // Chat has no task benchmark, so even a fully scored pair is uncertain.
    const chat = decide({ taskType: "chat" });
    expect(chat.target!.id).toBe("claude-haiku-5-5");
    expect(chat.confidence).toBe("uncertain");
    expect(chat.tradeoff).toContain("overall index (65 vs 37)");
  });

  it("marks the result uncertain if any step on the way down was unverified", () => {
    const fable = model("anthropic", "claude-fable-5-2");
    const haiku = model("anthropic", "claude-haiku-5-5");
    // A mid model with no task scores, between the two in price.
    const unscoredMid = fake(model("anthropic", "claude-sonnet-5-5"), { id: "unscored-mid", name: "Unscored Mid" });
    expect(taskScore(unscoredMid, "lcr")).toBeNull();
    const l = line({ taskType: "rag" });
    const d = chooseDowngrade(l, fable, (m) => listPriceCost(l, m), [fable, unscoredMid, haiku]);
    expect(d.target!.id).toBe("claude-haiku-5-5");
    expect(d.evidence!.status).toBe("supported"); // Haiku vs Fable is scored
    expect(d.confidence).toBe("uncertain"); // but the mid step was not
    expect(d.tradeoff).toContain("An earlier step on the way down was not verified");
  });

  it("processes each workload line on its own", () => {
    const lines = [
      line({ id: "code", taskType: "code" }),
      line({ id: "rag", taskType: "rag" }),
      line({ id: "frontier", quality: "frontier", taskType: "rag" }),
      line({ id: "mistral", provider: "mistral", modelId: "mistral-large-4" }),
    ];
    const finals = (ls: WorkloadLine[]) =>
      Object.fromEntries(
        estimateWorkload({ lines: ls }).lines.map((r) => [r.lineId, r.status === "ok" ? r.finalModel.id : r.status]),
      );
    const expected = {
      code: "claude-sonnet-5-5",
      rag: "claude-haiku-5-5",
      frontier: "claude-sonnet-5-5",
      mistral: "mistral-large-4",
    };
    expect(finals(lines)).toEqual(expected);
    expect(finals([...lines].reverse())).toEqual(expected);
    for (const l of lines) expect(finals([l])[l.id]).toBe(expected[l.id as keyof typeof expected]);
  });
});
