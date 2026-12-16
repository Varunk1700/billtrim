import { describe, expect, it } from "vitest";
import { estimateLine, estimateWorkload, type WorkloadResult } from "@/lib/engine/cost";
import { SIMPLE_SUBSETS, type RoutingEvidence } from "@/lib/engine/routing";
import { MODELS } from "@/lib/pricing/catalog";
import { QUALITY_REQUIREMENTS, TASK_TYPES, type WorkloadLine } from "@/lib/workload/schema";
import { expectMoney, priced, qaLine, saving } from "./helpers";

// Rule set on 16 Dec: the headline (optimised monthly cost, monthly and annual saving,
// lever totals) holds only supported savings. Routing without benchmark evidence is
// reported apart, as additional unverified savings, and must never leak into the headline.
// Made-up evidence below is labelled "(made up)" and exists only in tests.

function madeUpAgentic(scores: Record<string, number>): RoutingEvidence {
  const benchmark = { id: "fx", name: "Simple steps (made up)", measures: "single agentic steps", url: "https://example.test" };
  return {
    subsets: { ...SIMPLE_SUBSETS, agentic: { ...SIMPLE_SUBSETS.agentic, benchmark } },
    scores: Object.fromEntries(Object.entries(scores).map(([k, v]) => [k, { fx: v }])),
  };
}

function allPass(): RoutingEvidence {
  const subsets = { ...SIMPLE_SUBSETS };
  for (const t of TASK_TYPES) subsets[t] = { ...subsets[t], benchmark: { id: "fx-all", name: "All pass (made up)", measures: "anything", url: "https://example.test" } };
  return { subsets, scores: Object.fromEntries(MODELS.map((m) => [`${m.provider}/${m.id}`, { "fx-all": 50 }])) };
}

const fable = qaLine({ id: "fable", modelId: "claude-fable-5-2", taskType: "agentic" });
const large = qaLine({ id: "large", provider: "mistral", modelId: "mistral-large-4", quality: "cheapest", taskType: "code" });
const haiku = qaLine({ id: "haiku" });

function headlineAddsUp(w: WorkloadResult, label = "") {
  expectMoney(w.monthlySaving, w.currentMonthly - w.optimisedMonthly, `${label} saving`);
  expectMoney(w.leverTotals.reduce((s, t) => s + t.saving, 0), w.monthlySaving, `${label} levers`);
  expectMoney(w.annualSaving, 12 * w.monthlySaving, `${label} annual`);
}

describe("QA headline: supported and unverified savings kept apart", () => {
  it("reports a three-line workload worked out by hand", () => {
    // Fable agentic: $3,600 -> Sonnet $900 -> committed 20% -> $720. Routing 10% to Haiku is unverified:
    //   at the routing step 90k Sonnet $810 + 10k Haiku $4.50 = $814.50, $85.50 less; after the
    //   committed discount the optimised cost would be $651.60, so $68.40 less.
    // Mistral Large 4 cheapest code: $245 -> committed -> $196. Routing 15% to Ministral 3 8B is unverified:
    //   85k Large 4 $208.25 + 15k Ministral $5.625 = $213.875, $31.125 less; after committed, $24.90 less.
    // Haiku chat: $45 -> committed -> $36. Already small, nothing to route.
    const w = estimateWorkload({ lines: [fable, large, haiku] });
    expectMoney(w.currentMonthly, 3_600 + 245 + 45);
    expectMoney(w.optimisedMonthly, 720 + 196 + 36);
    expectMoney(w.monthlySaving, 3_890 - 952);
    expectMoney(w.annualSaving, 2_938 * 12);
    expect(w.leverTotals.find((t) => t.lever === "routing")!.saving).toBe(0);
    headlineAddsUp(w);

    expectMoney(w.unverified.monthly, 68.4 + 24.9);
    expectMoney(w.unverified.annual, 93.3 * 12);
    expect(w.unverified.lines.map((l) => l.lineId)).toEqual(["fable", "large"]);
    const [f, l] = w.unverified.lines;
    expect(f.simpleRequests).toEqual({ model: expect.objectContaining({ id: "claude-haiku-5-5" }), share: 0.1 });
    expect(f.remainingRequests).toEqual({ model: expect.objectContaining({ id: "claude-sonnet-5-5" }), share: 0.9 });
    expectMoney(f.monthly, 68.4);
    expect(l.simpleRequests).toEqual({ model: expect.objectContaining({ id: "ministral-3-8b" }), share: 0.15 });
    expect(l.remainingRequests).toEqual({ model: expect.objectContaining({ id: "mistral-large-4" }), share: 0.85 });
    expectMoney(l.monthly, 24.9);
  });

  it("explains each unverified saving: models, assumed share, missing evidence", () => {
    const w = estimateWorkload({ lines: [fable, large] });
    for (const l of w.unverified.lines) {
      expect(l.uncertainBecause, l.lineId).toMatch(/^No benchmark measures /);
      expect(l.note, l.lineId).toContain("our assumption, not measured from your traffic");
      expect(l.note, l.lineId).toContain("This is not in your savings total");
      expect(l.note, l.lineId).toContain(l.simpleRequests.model.name);
      expect(l.note, l.lineId).toContain(`keeping the rest on ${l.remainingRequests.model.name}`);
      expect(l.note, l.lineId).toContain(`$${l.monthly.toFixed(2)}`);
    }
  });

  it("moves routing into the headline, and out of the unverified list, once evidence supports it", () => {
    const supported = madeUpAgentic({ "anthropic/claude-fable-5-2": 90, "anthropic/claude-haiku-5-5": 85 });
    const w = estimateWorkload({ lines: [fable, large, haiku] }, { routingEvidence: supported });
    // Fable now routes for real: final $651.60 instead of $720, and the routing lever shows $85.50.
    expectMoney(w.optimisedMonthly, 651.6 + 196 + 36);
    expectMoney(w.leverTotals.find((t) => t.lever === "routing")!.saving, 85.5);
    expect(w.unverified.lines.map((l) => l.lineId)).toEqual(["large"]);
    headlineAddsUp(w);
  });
});

describe("QA headline: uncertain routing cannot enter the main total", () => {
  const everyLine = (extra: Partial<WorkloadLine> = {}) =>
    MODELS.flatMap((m) =>
      QUALITY_REQUIREMENTS.flatMap((quality) => TASK_TYPES.map((taskType) => qaLine({ provider: m.provider, modelId: m.id, quality, taskType, ...extra }))),
    );

  it("keeps the routing lever at zero on every line whose routing isn't counted", () => {
    for (const line of everyLine({ cachedPrefixShare: 0.5, batchableShare: 0.5 })) {
      const r = priced(estimateLine(line));
      const label = `${line.modelId} ${line.quality} ${line.taskType}`;
      if (!r.routingDecision.counted) expect(saving(r, "routing"), label).toBe(0);
      expectMoney(r.levers.reduce((s, l) => s + l.saving, 0), r.currentMonthly - r.optimisedMonthly, label);
    }
  });

  it("gives the same headline whether evidence is absent or only partly there (missing scores)", () => {
    const lines = [fable, large, haiku, qaLine({ id: "opus", modelId: "claude-opus-5-5", taskType: "agentic", cachedPrefixShare: 0.4 })];
    const none = estimateWorkload({ lines });
    const partial = estimateWorkload({ lines }, { routingEvidence: madeUpAgentic({ "anthropic/claude-fable-5-2": 90 }) });
    expect(partial.optimisedMonthly).toBe(none.optimisedMonthly);
    expect(partial.monthlySaving).toBe(none.monthlySaving);
    expect(JSON.stringify(partial.leverTotals)).toBe(JSON.stringify(none.leverTotals));
    expect(partial.unverified.lines.find((l) => l.lineId === "fable")!.uncertainBecause).toContain("has no score on it");
  });

  it("lowers the headline by exactly the unverified figure once evidence supports every routing", () => {
    // Proves the unverified figure was not already in the headline, and is not overstated.
    const evidence = allPass();
    let compared = 0;
    for (const line of everyLine({ cachedPrefixShare: 0.3, batchableShare: 0.4 })) {
      const today = priced(estimateLine(line));
      const p = today.routingDecision.potential;
      if (today.routingDecision.outcome !== "unverified" || !p) continue;
      const proven = priced(estimateLine(line, { routingEvidence: evidence }));
      const label = `${line.modelId} ${line.quality} ${line.taskType}`;
      expect(proven.routing!.model.id, label).toBe(p.simpleRequests.model.id);
      expectMoney(saving(proven, "routing"), p.routingStepSaving, label);
      expectMoney(proven.optimisedMonthly, today.optimisedMonthly - p.optimisedMonthlyReduction, label);
      compared++;
    }
    expect(compared).toBeGreaterThan(0);
  });

  it("adds unverified savings across lines without touching the supported totals", () => {
    const lines = everyLine().slice(0, 20).map((l, i) => ({ ...l, id: `l${i}` }));
    const w = estimateWorkload({ lines });
    headlineAddsUp(w, "sweep");
    const perLine = w.lines.reduce((s, l) => {
      if (l.status !== "ok") return s;
      const d = l.routingDecision;
      return s + (d.outcome === "unverified" && d.potential ? d.potential.optimisedMonthlyReduction : 0);
    }, 0);
    expectMoney(w.unverified.monthly, perLine);
    expect(w.unverified.monthly).toBeGreaterThanOrEqual(0);
  });
});
