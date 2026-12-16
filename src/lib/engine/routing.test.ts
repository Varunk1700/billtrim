import { describe, expect, it } from "vitest";
import { BENCHMARKS } from "../pricing/benchmarks";
import { MODELS, getModel, type ModelPricing } from "../pricing/catalog";
import { QUALITY_REQUIREMENTS, TASK_TYPES, type WorkloadLine } from "../workload/schema";
import { readFileSync } from "node:fs";
import { ROUTING_SHARE, downgradeFor, estimateLine, type LineResult } from "./cost";
import { SIMPLE_SUBSETS, type RoutingEvidence } from "./routing";

/**
 * Routing rule (decided 15 Dec): a small model only receives routed requests if it passes
 * the same checks a downgrade would, the line's quality tier and the task benchmark
 * against the ORIGINAL model. A request being "easy" never overrides a failed check.
 */

const RANK = { cheapest: 0, good_enough: 1, frontier: 2 } as const;

function line(overrides: Partial<WorkloadLine> = {}): WorkloadLine {
  return {
    id: "r",
    label: "",
    provider: "anthropic",
    modelId: "claude-fable-5-2",
    requestsPerMonth: 100_000,
    avgInputTokens: 2_000,
    avgOutputTokens: 500,
    taskType: "agentic",
    quality: "good_enough",
    cachedPrefixShare: 0,
    batchableShare: 0,
    ...overrides,
  };
}

function ok(r: LineResult) {
  if (r.status !== "ok") throw new Error("expected a priced line");
  return r;
}
const routingSaving = (r: ReturnType<typeof ok>) => r.levers.find((l) => l.lever === "routing")!.saving;

/** Made-up evidence for the agentic subset only: used to test the rule, never shipped. */
function fixture(scores: Record<string, number>): RoutingEvidence {
  const benchmark = { id: "fx-simple-steps", name: "Simple steps (made up)", measures: "single agentic steps", url: "https://example.test" };
  return {
    subsets: { ...SIMPLE_SUBSETS, agentic: { ...SIMPLE_SUBSETS.agentic, benchmark } },
    scores: Object.fromEntries(Object.entries(scores).map(([k, v]) => [k, { "fx-simple-steps": v }])),
  };
}

function everyLine(extra: Partial<WorkloadLine> = {}) {
  const out: { input: WorkloadLine; original: ModelPricing; r: ReturnType<typeof ok> }[] = [];
  for (const original of MODELS) {
    for (const quality of QUALITY_REQUIREMENTS) {
      for (const taskType of TASK_TYPES) {
        const input = line({ provider: original.provider, modelId: original.id, quality, taskType, ...extra });
        out.push({ input, original, r: ok(estimateLine(input)) });
      }
    }
  }
  return out;
}

describe("routing: task suitability", () => {
  it("never routes agentic requests from Fable, Opus or Sonnet to Haiku 5.5 (35.4 on AutomationBench-AA)", () => {
    for (const modelId of ["claude-fable-5-2", "claude-opus-5-5", "claude-sonnet-5-5"]) {
      for (const quality of QUALITY_REQUIREMENTS) {
        const r = ok(estimateLine(line({ modelId, quality, taskType: "agentic" })));
        expect(r.routing, `${modelId} ${quality}`).toBeNull();
        expect(routingSaving(r), `${modelId} ${quality}`).toBe(0);
      }
    }
  });

  it("explains on the line why routing to Haiku is not counted", () => {
    // After the downgrade the line is on Sonnet 5.5 at $900. Routing 10% to Haiku would leave
    // 90k on Sonnet ($810) and 10k on Haiku (10k x (2,000 x $0.10 + 500 x $0.50) / 1M = $4.50).
    const r = ok(estimateLine(line()));
    const d = r.routingDecision;
    expect(d.outcome).toBe("unverified");
    expect(d.model!.id).toBe("claude-haiku-5-5");
    expect(d.share).toBe(0.1);
    expect(d.subsetEvidence!.status).toBe("no_benchmark");
    // The whole-workload score is shown as context, not used as the routing check.
    expect(d.workloadEvidence).toMatchObject({ benchmark: { id: "automationbench" }, currentScore: 76.4, candidateScore: 35.4, status: "too_low" });
    expect(d.potential!.routingStepSaving).toBeCloseTo(900 - (810 + 4.5), 9);
    // After the 20% committed discount, the optimised cost would fall by 80% of that: $68.40.
    expect(d.potential!.optimisedMonthlyReduction).toBeCloseTo(85.5 * 0.8, 9);
    expect(d.uncertainBecause).toContain("No benchmark measures Claude Haiku 5.5");
    expect(d.note).toContain("Routing not counted");
    expect(d.note).toContain(BENCHMARKS.automationbench.name);
    expect(d.note).toContain("our assumption, not measured from your traffic");
    expect(d.note).toContain("This is not in your savings total");
  });

  it("never counts routing with today's evidence, because no simple-request benchmark covers these models", () => {
    for (const subset of Object.values(SIMPLE_SUBSETS)) expect(subset.benchmark).toBeNull();
    for (const { input, original, r } of everyLine({ cachedPrefixShare: 0.5, batchableShare: 0.5 })) {
      const label = `${original.id} ${input.quality} ${input.taskType}`;
      expect(r.routing, label).toBeNull();
      expect(routingSaving(r), label).toBe(0);
      expect(r.routingDecision.confidence, label).not.toBe("supported");
      if (r.routingDecision.outcome === "unverified") expect(r.routingDecision.potential!.optimisedMonthlyReduction, label).toBeGreaterThanOrEqual(0);
    }
  });

  it("turns routing off when the small model fails the simple-request benchmark (made-up scores)", () => {
    const evidence = fixture({ "anthropic/claude-fable-5-2": 80, "anthropic/claude-haiku-5-5": 69.9 });
    const r = ok(estimateLine(line(), { routingEvidence: evidence }));
    expect(r.routingDecision.outcome).toBe("subset_score_too_low");
    expect(r.routing).toBeNull();
    expect(routingSaving(r)).toBe(0);
    expect(r.routingDecision.note).toContain("69.9% vs 80% for Claude Fable 5.2 on Simple steps (made up)");
  });

  it("labels routing uncertain, and does not count it, when a simple-request score is missing (made-up scores)", () => {
    const evidence = fixture({ "anthropic/claude-fable-5-2": 80 });
    const r = ok(estimateLine(line(), { routingEvidence: evidence }));
    expect(r.routingDecision).toMatchObject({ outcome: "unverified", confidence: "uncertain", counted: false });
    expect(r.routingDecision.subsetEvidence!.status).toBe("missing_score");
    expect(r.routing).toBeNull();
    expect(routingSaving(r)).toBe(0);
  });
});

describe("routing: quality requirement", () => {
  it("never routes to a small model below the line's quality tier", () => {
    for (const { input, original, r } of everyLine()) {
      if (!r.routing) continue;
      expect(RANK[r.routing.model.qualityTier!], `${original.id} ${input.quality}`).toBeGreaterThanOrEqual(RANK[input.quality]);
    }
  });

  it("explains that a frontier line is not routed because no small model is frontier", () => {
    const r = ok(estimateLine(line({ quality: "frontier", taskType: "chat" })));
    expect(r.routing).toBeNull();
    expect(r.routingDecision.outcome).toBe("quality_below_requirement");
    expect(r.routingDecision.note).toMatch(/^Routing is off: /);
  });

  it("says when a line is already on a small model", () => {
    const r = ok(estimateLine(line({ modelId: "claude-haiku-5-5" })));
    expect(r.routingDecision.outcome).toBe("already_small");
    expect(r.routingDecision.note).toContain("already a small model");
  });
});

describe("routing: assumptions", () => {
  it("documents every simple-request share and its reason in ARCHITECTURE.md", () => {
    const doc = readFileSync(new URL("../../../ARCHITECTURE.md", import.meta.url), "utf8");
    for (const [task, subset] of Object.entries(SIMPLE_SUBSETS)) {
      const row = doc.split(/\r?\n/).find((l) => l.startsWith(`| ${task} |`));
      expect(row, task).toBeDefined();
      expect(row, task).toContain(`| ${Math.round(subset.share * 100)}% |`);
      expect(row, task).toContain(subset.category);
      expect(ROUTING_SHARE[task as keyof typeof ROUTING_SHARE]).toBe(subset.share);
    }
  });
});

describe("routing: no side effects", () => {
  it("gives every line exactly one routing decision, consistent with what was routed", () => {
    for (const { r } of everyLine({ cachedPrefixShare: 0.3, batchableShare: 0.4 })) {
      const d = r.routingDecision;
      expect(d.outcome === "routed").toBe(r.routing !== null);
      if (r.routing) {
        expect(d.model!.id).toBe(r.routing.model.id);
        expect(routingSaving(r)).toBeGreaterThan(0);
      } else {
        expect(routingSaving(r)).toBe(0);
      }
      expect(d.note).not.toMatch(/NaN|undefined|null/);
    }
  });

  it("leaves the downgrade decision exactly as the downgrade system makes it", () => {
    for (const { input, original, r } of everyLine()) {
      expect(JSON.stringify(r.downgrade), original.id).toBe(JSON.stringify(downgradeFor(input, getModel(original.provider, original.id)!)));
    }
  });

  it("keeps the waterfall exact: lever savings still add up to current minus optimised", () => {
    for (const { r } of everyLine({ cachedPrefixShare: 0.6, batchableShare: 0.5 })) {
      const total = r.levers.reduce((s, l) => s + l.saving, 0);
      expect(Math.abs(total - (r.currentMonthly - r.optimisedMonthly))).toBeLessThan(1e-9 * Math.max(1, r.currentMonthly));
    }
  });
});
