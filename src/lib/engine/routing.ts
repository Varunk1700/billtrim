import { MAX_TASK_DROP_POINTS } from "../pricing/benchmarks";
import { modelsInRole, roleOf, type ModelPricing } from "../pricing/catalog";
import type { TaskType, WorkloadLine } from "../workload/schema";
import { TIER_LABEL, TIER_RANK, taskEvidence, type TaskEvidence } from "./downgrade";

/**
 * Routing: send the SIMPLE requests of a line to a small model, and keep the rest on the
 * line's model (the original, or the downgrade target).
 *
 * The downgrade asks "can a cheaper model handle the WHOLE workload?" and checks the
 * workload's task benchmark. Routing asks a different question: "can the small model
 * handle the simple subset?" So it has its own check, on evidence about that subset:
 *
 *   1. The small model meets the line's quality tier.
 *   2. A benchmark that measures the simple subset scores it at most 10 points below the
 *      line's ORIGINAL model. The workload's own task benchmark is not used here: it
 *      measures the hard requests too, so it neither proves nor rules out the subset.
 *
 * Only routing that passes both checks on real scores ("supported") goes into the
 * savings. Without subset evidence, routing is shown as "uncertain" with the saving it
 * might give, so a team can test it on its own traffic, but it is not counted: the
 * share of simple requests is already an estimate, and an unverified model on top of an
 * unverified share would be two guesses presented as a saving. Its potential saving is
 * reported separately (RoutingDecision.potential, WorkloadResult.unverified) and never
 * enters the lever savings, the optimised cost or the headline saving.
 *
 * Adding real evidence later needs no code change: give the subset a benchmark in
 * SIMPLE_SUBSETS and the scores in SUBSET_SCORES. Wherever the small model is then
 * within 10 points of the original, routing becomes "supported" and is counted.
 *
 * On 16 Dec no independent benchmark measured simple requests on the catalogue's current
 * small models (see ARCHITECTURE.md, "Routing evidence"), so no subset has one yet.
 */

export interface SubsetBenchmark {
  id: string;
  name: string;
  /** What the benchmark measures, in plain words. */
  measures: string;
  url: string;
}

export interface SimpleSubset {
  /** What counts as a simple request in this kind of workload. */
  category: string;
  /** Assumed share of the line's requests that are simple. An estimate, not measured traffic. */
  share: number;
  /** Why this share was chosen. */
  shareRationale: string;
  /** A benchmark that measures these simple requests on the catalogue's models, or null. */
  benchmark: SubsetBenchmark | null;
  /** Why there is, or isn't, evidence for the subset. */
  evidenceNote: string;
}

export interface RoutingEvidence {
  subsets: Record<TaskType, SimpleSubset>;
  /** Subset benchmark scores (percentages), keyed by "provider/id", then benchmark id. */
  scores: Record<string, Record<string, number>>;
}

const NO_SUBSET_BENCHMARK =
  "Artificial Analysis does not run a benchmark of simple requests on the current small models. IFBench and τ²-Bench, the closest, are legacy evaluations with no scores for them.";

/** The simple-request subsets, their assumed shares and why. Mirrored in ARCHITECTURE.md. */
export const SIMPLE_SUBSETS: Record<TaskType, SimpleSubset> = {
  classification: {
    category: "single-label classification or field extraction into a fixed format",
    share: 0.4,
    shareRationale:
      "Classification and extraction requests are mostly short with a fixed output, so this is the largest share. It stays below half because ambiguous or borderline items need the stronger model.",
    benchmark: null,
    evidenceNote: `${NO_SUBSET_BENCHMARK} No classification benchmark covers these models at all.`,
  },
  chat: {
    category: "short single-turn questions, FAQs and rephrasing",
    share: 0.3,
    shareRationale:
      "Chat mixes small talk and FAQs with harder questions. Without seeing the traffic we assume under a third is simple.",
    benchmark: null,
    evidenceNote: NO_SUBSET_BENCHMARK,
  },
  summarisation: {
    category: "short documents, well under the long-context range",
    share: 0.3,
    shareRationale:
      "Many summaries are of short texts, but long or technical documents are where models differ, so we assume under a third.",
    benchmark: null,
    evidenceNote: `${NO_SUBSET_BENCHMARK} AA-LCR measures long documents, which is the hard part, not this subset.`,
  },
  rag: {
    category: "single-fact lookups answered from one retrieved passage",
    share: 0.25,
    shareRationale:
      "Depends heavily on the questions. We assume a quarter are direct lookups; multi-part or comparative questions are not.",
    benchmark: null,
    evidenceNote: `${NO_SUBSET_BENCHMARK} AA-LCR measures multi-part reasoning over long documents, not single lookups.`,
  },
  code: {
    category: "boilerplate, small edits and code explanations",
    share: 0.15,
    shareRationale:
      "Kept small: code mistakes are costly and easy to miss, and simple-looking edits often need context from the whole repository.",
    benchmark: null,
    evidenceNote: `${NO_SUBSET_BENCHMARK} FrontierCode-AA measures full repository changes, not small edits.`,
  },
  agentic: {
    category: "single intent-classification or argument-extraction steps inside the workflow",
    share: 0.1,
    shareRationale:
      "The most conservative share: an early mistake in a multi-step workflow carries through every later step.",
    benchmark: null,
    evidenceNote: `${NO_SUBSET_BENCHMARK} AutomationBench-AA measures whole multi-step tasks, not single steps.`,
  },
};

/** No subset scores yet: every subset above has no benchmark. */
export const SUBSET_SCORES: Record<string, Record<string, number>> = {};

export const ROUTING_EVIDENCE: RoutingEvidence = { subsets: SIMPLE_SUBSETS, scores: SUBSET_SCORES };

export type SubsetEvidenceStatus =
  /** Both models have a subset score and the drop is within the limit. */
  | "supported"
  /** The small model scores more than the limit below the original on the subset. */
  | "too_low"
  /** The subset has a benchmark, but one of the models has no score on it. */
  | "missing_score"
  /** No benchmark measures this subset. */
  | "no_benchmark";

export interface SubsetEvidence {
  benchmark: SubsetBenchmark | null;
  /** Score of the line's original model. */
  originalScore: number | null;
  candidateScore: number | null;
  status: SubsetEvidenceStatus;
}

export type RoutingOutcome =
  /** Simple requests go to the small model, backed by subset evidence. Counted in the savings. */
  | "routed"
  /** A small model meets the quality tier, but nothing measures it on the simple subset. Not counted. */
  | "unverified"
  /** The small model scores too far below the original on the simple subset. */
  | "subset_score_too_low"
  /** The line is already on a small model. */
  | "already_small"
  /** The provider has no other tiered small model. */
  | "no_model"
  /** No small model meets the line's quality tier (always the case on frontier lines). */
  | "quality_below_requirement"
  /** The small model passed, but routing to it would not lower the cost. */
  | "not_cheaper";

export interface RoutingDecision {
  outcome: RoutingOutcome;
  /** The simple subset for this kind of workload, with its assumed share and rationale. */
  subset: SimpleSubset;
  /** The small model concerned: the one routed to, or the one that was checked and not used. */
  model: ModelPricing | null;
  /** The assumed share of simple requests. Always an estimate, never measured traffic. */
  share: number;
  /** Who handles what. When nothing is routed, every request stays on `remaining.model`. */
  simpleRequests: { model: ModelPricing; share: number } | null;
  remainingRequests: { model: ModelPricing; share: number };
  /** Evidence about the simple subset: the check routing actually uses. */
  subsetEvidence: SubsetEvidence | null;
  /** The small model on the whole workload's benchmark. Context only, not the routing check. */
  workloadEvidence: TaskEvidence | null;
  /** "supported" only when subset scores back it; "uncertain" when the evidence is missing. */
  confidence: "supported" | "uncertain" | null;
  /** True only for routing that is in the savings. */
  counted: boolean;
  /** Why the routing is uncertain: which evidence is missing. Null unless outcome is "unverified". */
  uncertainBecause: string | null;
  /** For uncertain routing: who would handle what, and what it might save. Never in any supported total. */
  potential: PotentialRouting | null;
  /** One to three plain sentences for the results page. */
  note: string;
}

export interface PotentialRouting {
  simpleRequests: { model: ModelPricing; share: number };
  remainingRequests: { model: ModelPricing; share: number };
  /** What the routing lever would save if it were counted. */
  routingStepSaving: number;
  /**
   * How much lower the optimised monthly cost would be, after the levers that follow
   * routing (the committed discount). This is the figure to show as "additional
   * potential saving" next to the headline, since it adds to it without overlap.
   */
  optimisedMonthlyReduction: number;
}

const pct = (share: number) => `${Math.round(share * 100)}%`;
const usd = (n: number) => `$${n < 1 ? n.toFixed(3) : n.toFixed(2)}`;
const key = (m: ModelPricing) => `${m.provider}/${m.id}`;

export function subsetEvidence(
  subset: SimpleSubset,
  original: ModelPricing,
  candidate: ModelPricing,
  scores: RoutingEvidence["scores"],
): SubsetEvidence {
  const b = subset.benchmark;
  if (!b) return { benchmark: null, originalScore: null, candidateScore: null, status: "no_benchmark" };
  const originalScore = scores[key(original)]?.[b.id] ?? null;
  const candidateScore = scores[key(candidate)]?.[b.id] ?? null;
  if (originalScore === null || candidateScore === null) return { benchmark: b, originalScore, candidateScore, status: "missing_score" };
  return { benchmark: b, originalScore, candidateScore, status: originalScore - candidateScore > MAX_TASK_DROP_POINTS ? "too_low" : "supported" };
}

/**
 * Decide routing for a line. `current` is the model the line is on after the downgrade;
 * `original` is the model the user entered, which every check compares against.
 * `priceOf` ranks candidates; `potentialOf(model)` gives what routing the simple share to
 * `model` would save (used only for the potential saving of unverified routing).
 */
export function decideRouting(
  line: WorkloadLine,
  original: ModelPricing,
  current: ModelPricing,
  priceOf: (model: ModelPricing) => number,
  potentialOf: (model: ModelPricing) => Pick<PotentialRouting, "routingStepSaving" | "optimisedMonthlyReduction">,
  evidence: RoutingEvidence = ROUTING_EVIDENCE,
  models?: readonly ModelPricing[],
): RoutingDecision {
  const subset = evidence.subsets[line.taskType];
  const share = subset.share;
  const base = {
    subset,
    share,
    simpleRequests: null,
    remainingRequests: { model: current, share: 1 },
    subsetEvidence: null,
    workloadEvidence: null,
    confidence: null,
    counted: false,
    uncertainBecause: null,
    potential: null,
  } satisfies Partial<RoutingDecision>;
  const off = (outcome: RoutingOutcome, note: string, extra: Partial<RoutingDecision> = {}): RoutingDecision => ({
    ...base,
    outcome,
    model: null,
    note,
    ...extra,
  });

  if (roleOf(current) === "small") {
    return off("already_small", `Routing is off: ${current.name} is already a small model, so there is nothing smaller to route to.`);
  }
  const smalls = modelsInRole(original.provider, "small", models).filter((m) => m.qualityTier !== null && m.id !== current.id && m.id !== original.id);
  if (smalls.length === 0) {
    return off("no_model", "Routing is off: there is no other small model from this provider to route to.");
  }
  const meetsQuality = smalls.filter((m) => TIER_RANK[m.qualityTier!] >= TIER_RANK[line.quality]);
  if (meetsQuality.length === 0) {
    return off(
      "quality_below_requirement",
      `Routing is off: no small model meets your "${TIER_LABEL[line.quality]}" quality bar (${smalls.map((m) => `${m.name} is "${TIER_LABEL[m.qualityTier!]}"`).join(", ")}).`,
    );
  }

  const RANK: Record<SubsetEvidenceStatus, number> = { supported: 0, missing_score: 1, no_benchmark: 1, too_low: 2 };
  const checked = meetsQuality
    .map((m) => ({ model: m, ev: subsetEvidence(subset, original, m, evidence.scores), price: priceOf(m) }))
    .sort((a, b) => RANK[a.ev.status] - RANK[b.ev.status] || a.price - b.price || a.model.id.localeCompare(b.model.id));
  const best = checked[0];
  const workloadEvidence = taskEvidence(line.taskType, original, best.model);
  const estimate = `an estimated ${pct(share)} of requests (${subset.category}; our assumption, not measured from your traffic)`;

  if (best.ev.status === "too_low") {
    const e = best.ev;
    return off(
      "subset_score_too_low",
      `Routing is off: ${best.model.name} scores ${e.candidateScore}% vs ${e.originalScore}% for ${original.name} on ${e.benchmark!.name}, which measures ${e.benchmark!.measures}, more than ${MAX_TASK_DROP_POINTS} points lower.`,
      { model: best.model, subsetEvidence: e, workloadEvidence },
    );
  }

  if (best.ev.status === "supported") {
    const e = best.ev;
    return {
      ...base,
      outcome: "routed",
      model: best.model,
      simpleRequests: { model: best.model, share },
      remainingRequests: { model: current, share: 1 - share },
      subsetEvidence: e,
      workloadEvidence,
      confidence: "supported",
      counted: true,
      note: `Route ${estimate} to ${best.model.name}; the rest stay on ${current.name}. On ${e.benchmark!.name}, which measures ${e.benchmark!.measures}, ${best.model.name} scores ${e.candidateScore}% vs ${e.originalScore}% for ${original.name}.`,
    };
  }

  // No subset evidence: show what routing might save, but don't count it.
  const p = potentialOf(best.model);
  if (p.routingStepSaving <= 0) {
    return off("not_cheaper", `Routing is off: sending simple requests to ${best.model.name} would not lower the cost of this line.`, { model: best.model });
  }
  const potential: PotentialRouting = {
    simpleRequests: { model: best.model, share },
    remainingRequests: { model: current, share: 1 - share },
    routingStepSaving: p.routingStepSaving,
    optimisedMonthlyReduction: Math.max(0, p.optimisedMonthlyReduction),
  };
  const uncertainBecause =
    best.ev.status === "no_benchmark"
      ? `No benchmark measures ${best.model.name} on ${subset.category}. ${subset.evidenceNote}`
      : `${subset.benchmark!.name} measures these requests, but ${best.ev.candidateScore === null ? best.model.name : original.name} has no score on it, so the two models can't be compared.`;
  const workloadContext =
    workloadEvidence.status === "too_low"
      ? ` Its ${workloadEvidence.benchmark!.name} score (${workloadEvidence.candidateScore}% vs ${workloadEvidence.currentScore}%) covers whole ${line.taskType} tasks, so it doesn't settle the simple ones either way.`
      : "";
  const why =
    best.ev.status === "no_benchmark"
      ? `no benchmark measures ${best.model.name} on ${subset.category}`
      : `${best.ev.candidateScore === null ? best.model.name : original.name} has no ${subset.benchmark!.name} score`;
  return off(
    "unverified",
    `Routing not counted: ${why}.${workloadContext} If it holds, sending ${estimate} to ${best.model.name} and keeping the rest on ${current.name} would lower your monthly cost by about ${usd(potential.optimisedMonthlyReduction)}. This is not in your savings total; test it on your own requests first.`,
    { model: best.model, subsetEvidence: best.ev, workloadEvidence, confidence: "uncertain", uncertainBecause, potential },
  );
}
