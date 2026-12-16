import { describe, expect, it } from "vitest";
import { LEVER_ORDER, estimateLine } from "@/lib/engine/cost";
import { chooseDowngrade } from "@/lib/engine/downgrade";
import { SIMPLE_SUBSETS, decideRouting, type RoutingEvidence } from "@/lib/engine/routing";
import { MODELS, getModel, ratesFor, type ModelPricing } from "@/lib/pricing/catalog";
import { QUALITY_REQUIREMENTS, TASK_TYPES, type TaskType, type WorkloadLine } from "@/lib/workload/schema";
import { expectMoney, priced, qaLine, saving } from "./helpers";

// Routing rule set on 16 Dec: downgrade asks whether a cheaper model can take the WHOLE
// workload (task benchmark); routing asks whether a small model can take the SIMPLE
// subset, checked on evidence about that subset, against the original model. Only
// routing backed by subset scores is counted; without them it is "uncertain" and shown
// as a potential saving. No benchmark of simple requests covers today's small models,
// so every test that needs one uses made-up scores, named "(made up)" and never shipped.

const anthropic = (id: string) => getModel("anthropic", id)!;
const FABLE = anthropic("claude-fable-5-2");
const SONNET = anthropic("claude-sonnet-5-5");

function madeUp(task: TaskType, scores: Record<string, number>, base: RoutingEvidence["subsets"] = SIMPLE_SUBSETS): RoutingEvidence {
  const id = `fx-${task}`;
  return {
    subsets: { ...base, [task]: { ...base[task], benchmark: { id, name: `Simple ${task} (made up)`, measures: `simple ${task} requests`, url: "https://example.test" } } },
    scores: Object.fromEntries(Object.entries(scores).map(([k, v]) => [k, { [id]: v }])),
  };
}

/** Every task gets a made-up subset benchmark on which every model scores the same, so every check passes. */
function allPass(): RoutingEvidence {
  const subsets = { ...SIMPLE_SUBSETS };
  for (const t of TASK_TYPES) subsets[t] = { ...subsets[t], benchmark: { id: "fx-all", name: "All pass (made up)", measures: "anything", url: "https://example.test" } };
  return { subsets, scores: Object.fromEntries(MODELS.map((m) => [`${m.provider}/${m.id}`, { "fx-all": 50 }])) };
}

/** List-price cost from the catalogue's rates, worked out here rather than by the engine. */
const listCost = (line: WorkloadLine, model: ModelPricing, requests: number) => {
  const r = ratesFor(model, line.avgInputTokens)!;
  return (requests * (line.avgInputTokens * r.inputPerM + line.avgOutputTokens * r.outputPerM)) / 1e6;
};

const fableAgentic = qaLine({ modelId: "claude-fable-5-2", taskType: "agentic" });
const HAIKU_PASSES_SIMPLE_STEPS = madeUp("agentic", { "anthropic/claude-fable-5-2": 90, "anthropic/claude-haiku-5-5": 85 });

describe("QA routing: downgrade and routing are separate questions", () => {
  it("routes simple agentic steps to Haiku when subset evidence backs it, though Haiku fails the whole-workload benchmark", () => {
    const r = priced(estimateLine(fableAgentic, { routingEvidence: HAIKU_PASSES_SIMPLE_STEPS }));
    // Whole workload: Haiku scores 35.4 vs 76.4 on AutomationBench-AA, so the downgrade stops at Sonnet 5.5.
    expect(r.finalModel.id).toBe("claude-sonnet-5-5");
    expect(r.routingDecision.workloadEvidence!.status).toBe("too_low");
    // Simple steps (made up): 85 vs 90, within 10 points, so 10% goes to Haiku and counts.
    expect(r.routingDecision).toMatchObject({ outcome: "routed", confidence: "supported", counted: true, share: 0.1 });
    expect(r.routing).toEqual({ model: expect.objectContaining({ id: "claude-haiku-5-5" }), share: 0.1 });
  });

  it("gives the same downgrade whatever the routing evidence says", () => {
    for (const evidence of [undefined, HAIKU_PASSES_SIMPLE_STEPS, allPass()]) {
      for (const taskType of TASK_TYPES) {
        const line = qaLine({ modelId: "claude-fable-5-2", taskType });
        const r = priced(estimateLine(line, { routingEvidence: evidence }));
        const alone = chooseDowngrade(line, FABLE, (m) => listCost(line, m, line.requestsPerMonth));
        expect(r.downgrade.outcome, taskType).toBe(alone.outcome);
        expect(r.finalModel.id, taskType).toBe(alone.target?.id ?? FABLE.id);
      }
    }
  });

  it("never uses the whole-workload benchmark as the routing check", () => {
    // Haiku fails AutomationBench-AA by 41 points. With made-up subset scores that pass, routing goes ahead;
    // with none, it is uncertain, not "too low": the workload score is context only.
    expect(priced(estimateLine(fableAgentic, { routingEvidence: HAIKU_PASSES_SIMPLE_STEPS })).routingDecision.outcome).toBe("routed");
    expect(priced(estimateLine(fableAgentic)).routingDecision.outcome).toBe("unverified");
  });
});

describe("QA routing: evidence and labels", () => {
  it("does not route agentic requests to Haiku automatically", () => {
    for (const modelId of ["claude-fable-5-2", "claude-opus-5-5", "claude-sonnet-5-5"]) {
      for (const quality of QUALITY_REQUIREMENTS) {
        const r = priced(estimateLine(qaLine({ modelId, quality, taskType: "agentic" })));
        expect(r.routing, `${modelId} ${quality}`).toBeNull();
        expect(saving(r, "routing")).toBe(0);
      }
    }
    // Made-up subset scores where Haiku is 10.1 points behind Fable: still not routed.
    const behind = madeUp("agentic", { "anthropic/claude-fable-5-2": 90, "anthropic/claude-haiku-5-5": 79.9 });
    expect(priced(estimateLine(fableAgentic, { routingEvidence: behind })).routingDecision.outcome).toBe("subset_score_too_low");
  });

  it("evaluates simple classification requests on classification evidence, not the workload's", () => {
    // Called directly: with today's catalogue a classification line usually downgrades all the way to the
    // small model, because downgrade has no classification benchmark, so routing rarely gets a say.
    const line = qaLine({ modelId: "claude-fable-5-2", taskType: "classification" });
    const pass = madeUp("classification", { "anthropic/claude-fable-5-2": 92, "anthropic/claude-haiku-5-5": 88 });
    const fail = madeUp("classification", { "anthropic/claude-fable-5-2": 92, "anthropic/claude-haiku-5-5": 70 });
    const decide = (evidence: RoutingEvidence) =>
      decideRouting(line, FABLE, SONNET, (m) => listCost(line, m, 1), () => ({ routingStepSaving: 1, optimisedMonthlyReduction: 0.8 }), evidence);
    const ok = decide(pass);
    expect(ok.subsetEvidence).toMatchObject({ benchmark: { id: "fx-classification" }, originalScore: 92, candidateScore: 88, status: "supported" });
    expect(ok.outcome).toBe("routed");
    expect(ok.share).toBe(0.4);
    expect(decide(fail).outcome).toBe("subset_score_too_low");
    // Evidence for a different subset doesn't count for classification.
    expect(decide(HAIKU_PASSES_SIMPLE_STEPS).outcome).toBe("unverified");
    // The real data says why there is no classification evidence.
    expect(SIMPLE_SUBSETS.classification.evidenceNote).toContain("No classification benchmark");
  });

  it("labels missing evidence uncertain and never counts it", () => {
    const missing = madeUp("agentic", { "anthropic/claude-fable-5-2": 90 });
    for (const evidence of [undefined, missing]) {
      const d = priced(estimateLine(fableAgentic, { routingEvidence: evidence })).routingDecision;
      expect(d).toMatchObject({ outcome: "unverified", confidence: "uncertain", counted: false, simpleRequests: null });
    }
  });

  it("never presents an unsupported assumption as a benchmark-backed fact", () => {
    for (const model of MODELS) {
      for (const quality of QUALITY_REQUIREMENTS) {
        for (const taskType of TASK_TYPES) {
          const d = priced(estimateLine(qaLine({ provider: model.provider, modelId: model.id, quality, taskType }))).routingDecision;
          const label = `${model.id} ${quality} ${taskType}`;
          expect(d.confidence, label).not.toBe("supported");
          expect(d.counted, label).toBe(false);
          if (d.outcome === "unverified") {
            expect(d.note, label).toMatch(/^Routing not counted: /);
            expect(d.note, label).toContain("our assumption, not measured from your traffic");
            expect(d.note, label).not.toMatch(/passes|proven|verified on/);
          }
        }
      }
    }
  });
});

describe("QA routing: the arithmetic", () => {
  it("splits the requests 90/10 and adds the routing saving once, worked out by hand", () => {
    // Downgrade: $3,600 to Sonnet $900. Routing: 90k on Sonnet = 90k x (2,000 x $2 + 500 x $10) / 1M = $810;
    // 10k on Haiku = 10k x (2,000 x $0.10 + 500 x $0.50) / 1M = $4.50. $814.50, saves $85.50.
    // Committed 20% of $814.50 = $162.90. Final $651.60.
    const r = priced(estimateLine(fableAgentic, { routingEvidence: HAIKU_PASSES_SIMPLE_STEPS }));
    const expected = { downgrade: 2_700, caching: 0, batch: 0, routing: 85.5, committed: 162.9 };
    for (const [lever, value] of Object.entries(expected)) expectMoney(saving(r, lever), value, lever);
    expectMoney(r.optimisedMonthly, 651.6);
    expect(r.routingDecision.simpleRequests).toEqual({ model: expect.objectContaining({ id: "claude-haiku-5-5" }), share: 0.1 });
    expect(r.routingDecision.remainingRequests).toEqual({ model: expect.objectContaining({ id: "claude-sonnet-5-5" }), share: 0.9 });
  });

  it("keeps per-stream caching right when routing is counted (50% prefix)", () => {
    // After caching, Sonnet is $730.736. With 10% routed: Sonnet 90k cached = $180 + $450 + 8,640 writes $21.60
    // + 81,360 reads $8.136 = $659.736; Haiku 10k is cheaper without caching ($4.50 vs $4.5936). Saves $66.50.
    const r = priced(estimateLine(qaLine({ modelId: "claude-fable-5-2", taskType: "agentic", cachedPrefixShare: 0.5 }), { routingEvidence: HAIKU_PASSES_SIMPLE_STEPS }));
    expectMoney(saving(r, "routing"), 66.5);
    expectMoney(r.optimisedMonthly, 664.236 * 0.8);
  });

  it("applies each documented share, with simple and remaining requests adding up to the workload", () => {
    const evidence = allPass();
    let routedLines = 0;
    for (const model of MODELS) {
      for (const quality of QUALITY_REQUIREMENTS) {
        for (const taskType of TASK_TYPES) {
          const line = qaLine({ provider: model.provider, modelId: model.id, quality, taskType });
          const r = priced(estimateLine(line, { routingEvidence: evidence }));
          const d = r.routingDecision;
          const label = `${model.id} ${quality} ${taskType}`;
          expect(d.remainingRequests.model.id, label).toBe(r.finalModel.id);
          if (!r.routing) {
            expect(d.remainingRequests.share, label).toBe(1);
            continue;
          }
          routedLines++;
          expect(r.routing.share, label).toBe(SIMPLE_SUBSETS[taskType].share);
          expect(d.simpleRequests!.share + d.remainingRequests.share, label).toBeCloseTo(1, 12);
          // No request counted twice: the routed bill is exactly the remaining requests on the line's model
          // plus the simple requests on the small model (no caching or batch on these lines).
          const n = line.requestsPerMonth;
          const share = r.routing.share;
          const routedBill = listCost(line, r.finalModel, n - n * share) + listCost(line, r.routing.model, n * share);
          const beforeRouting = listCost(line, r.finalModel, n);
          expectMoney(saving(r, "routing"), beforeRouting - routedBill, label);
        }
      }
    }
    expect(routedLines).toBeGreaterThan(0);
  });

  it("keeps every waterfall exact and non-negative when routing is counted", () => {
    const evidence = allPass();
    for (const model of MODELS) {
      for (const taskType of TASK_TYPES) {
        for (const [cachedPrefixShare, batchableShare, requestsPerMonth] of [[0, 0, 100_000], [0.6, 0.5, 100_000], [1, 1, 500], [0.3, 0.7, 7]]) {
          const r = priced(estimateLine(qaLine({ provider: model.provider, modelId: model.id, quality: "cheapest", taskType, cachedPrefixShare, batchableShare, requestsPerMonth }), { routingEvidence: evidence }));
          const label = `${model.id} ${taskType} ${cachedPrefixShare} ${batchableShare} ${requestsPerMonth}`;
          expect(r.levers.map((l) => l.lever), label).toEqual([...LEVER_ORDER]);
          expectMoney(r.levers.reduce((s, l) => s + l.saving, 0), r.currentMonthly - r.optimisedMonthly, label);
          for (const l of r.levers) expect(l.saving, `${label} ${l.lever}`).toBeGreaterThanOrEqual(0);
          expect(r.optimisedMonthly, label).toBeGreaterThanOrEqual(0);
          if (r.routing) expect(r.routing.share, label).toBeLessThan(1);
        }
      }
    }
  });

  it("never adds a potential (uncounted) routing saving to the totals", () => {
    const r = priced(estimateLine(qaLine({ modelId: "claude-fable-5-2", taskType: "agentic" })));
    expectMoney(r.routingDecision.potential!.routingStepSaving, 85.5);
    expectMoney(r.routingDecision.potential!.optimisedMonthlyReduction, 68.4);
    expect(saving(r, "routing")).toBe(0);
    expectMoney(r.optimisedMonthly, 900 * 0.8);
  });
});
