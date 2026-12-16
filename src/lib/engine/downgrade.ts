import {
  BENCHMARKS,
  MAX_TASK_DROP_POINTS,
  TASK_BENCHMARK,
  taskScore,
  type Benchmark,
} from "../pricing/benchmarks";
import {
  MODELS,
  ROLE_ORDER,
  modelsInRole,
  roleOf,
  type ModelPricing,
  type QualityTier,
  type Role,
} from "../pricing/catalog";
import type { TaskType, WorkloadLine } from "../workload/schema";

/**
 * The downgrade rule: walk down the lineup one role at a time.
 *
 * Starting from the line's ORIGINAL model, look at the next role down (flagship -> mid,
 * mid -> small). A model at that role passes if:
 *   1. its quality tier meets the line's quality requirement, and
 *   2. it scores no more than MAX_TASK_DROP_POINTS below the ORIGINAL model on the
 *      benchmark for the line's task. (Always the original, never the previous step,
 *      so small drops can't add up to a big one.) A missing score doesn't fail the
 *      check, but marks the result "uncertain".
 * If one or more models pass, the cheapest becomes the newest accepted step and the walk
 * moves on to the next role. If none pass, the walk stops there: it never skips a role.
 *
 * The recommendation is the cheapest model among the original and the accepted steps.
 */

export const TIER_RANK: Record<QualityTier, number> = { cheapest: 0, good_enough: 1, frontier: 2 };

export type EvidenceStatus =
  /** Both models have a score and the drop is within the limit. */
  | "supported"
  /** Both models have a score and the candidate drops too far. */
  | "too_low"
  /** The task has a benchmark, but one of the two models has no score on it. */
  | "missing_score"
  /** No independent benchmark covers this task type for these models. */
  | "no_benchmark";

export interface TaskEvidence {
  task: TaskType;
  benchmark: { id: Benchmark; name: string; url: string } | null;
  /** Score of the line's original model. */
  currentScore: number | null;
  candidateScore: number | null;
  status: EvidenceStatus;
}

/** What happened at one role on the way down. */
export interface DowngradeStep {
  role: Role;
  result: "accepted" | "no_model" | "quality_below_requirement" | "task_score_too_low";
  /** The model accepted at this role, or the closest one that failed. Null if there was none. */
  model: ModelPricing | null;
  /** Task evidence for `model` against the original model. */
  evidence: TaskEvidence | null;
  /** Monthly cost of the line on `model` at list price. */
  monthlyCost: number | null;
  /** One plain sentence on what happened at this role. */
  note: string;
}

export type DowngradeOutcome =
  | "switch"
  | "keep_smallest_role"
  | "keep_no_model_at_next_role"
  | "keep_quality_below_requirement"
  | "keep_task_score_too_low"
  | "keep_not_cheaper";

export interface DowngradeDecision {
  outcome: DowngradeOutcome;
  currentRole: Role;
  /** The role one step down from the original model, or null if it is already small. */
  nextRole: Role | null;
  /** The model to switch to, or null when the line keeps its model. */
  target: ModelPricing | null;
  /** Role of the recommended model (the original's role when nothing changes). */
  finalRole: Role;
  /** Every role the walk looked at, in order. The last one explains why it stopped. */
  steps: DowngradeStep[];
  /**
   * Task evidence for the target against the original model, or for the first rejected
   * candidate when the line keeps its model because of task fit.
   */
  evidence: TaskEvidence | null;
  /**
   * "supported" only if every accepted step up to the target has a task benchmark score
   * for both models; otherwise "uncertain". Null when nothing changes.
   */
  confidence: "supported" | "uncertain" | null;
  /** Plain sentences on what the user gives up, or why nothing changes. */
  tradeoff: string;
}

export function taskEvidence(task: TaskType, original: ModelPricing, candidate: ModelPricing): TaskEvidence {
  const id = TASK_BENCHMARK[task];
  if (!id) return { task, benchmark: null, currentScore: null, candidateScore: null, status: "no_benchmark" };
  const currentScore = taskScore(original, id);
  const candidateScore = taskScore(candidate, id);
  const benchmark = { id, name: BENCHMARKS[id].name, url: BENCHMARKS[id].url };
  let status: EvidenceStatus = "missing_score";
  if (currentScore !== null && candidateScore !== null) {
    status = currentScore - candidateScore > MAX_TASK_DROP_POINTS ? "too_low" : "supported";
  }
  return { task, benchmark, currentScore, candidateScore, status };
}

const EVIDENCE_RANK: Record<EvidenceStatus, number> = { supported: 0, missing_score: 1, no_benchmark: 1, too_low: 2 };
const points = (n: number) => `${Math.abs(n).toFixed(1)} points`;
export const TIER_LABEL: Record<QualityTier, string> = {
  frontier: "frontier",
  good_enough: "good enough",
  cheapest: "cheapest that works",
};

function evidenceSentence(original: ModelPricing, target: ModelPricing, e: TaskEvidence): string {
  if (e.status === "supported") {
    const diff = e.candidateScore! - e.currentScore!;
    const change = diff >= 0 ? `${points(diff)} higher` : `${points(diff)} lower`;
    return `On ${e.benchmark!.name}, the ${e.task} benchmark, ${target.name} scores ${e.candidateScore}% vs ${e.currentScore}% for ${original.name} (${change}).`;
  }
  const basis =
    original.aaIndex !== null && target.aaIndex !== null
      ? `the overall index (${original.aaIndex} vs ${target.aaIndex})`
      : `${target.name}'s "${TIER_LABEL[target.qualityTier!]}" quality tier`;
  if (e.status === "no_benchmark") {
    return `Not verified for ${e.task}: no independent ${e.task} benchmark covers these models, so this relies on ${basis}.`;
  }
  const missing = [e.currentScore === null ? original.name : null, e.candidateScore === null ? target.name : null].filter(
    (name): name is string => name !== null,
  );
  const who = missing.length === 2 ? `${missing.join(" and ")} have` : `${missing[0]} has`;
  return `Not verified for ${e.task}: ${who} no published ${e.benchmark!.name} score, so this relies on ${basis}.`;
}

const rankCandidates = (
  a: { evidence: TaskEvidence; price: number; model: ModelPricing },
  b: { evidence: TaskEvidence; price: number; model: ModelPricing },
) =>
  a.price - b.price ||
  EVIDENCE_RANK[a.evidence.status] - EVIDENCE_RANK[b.evidence.status] ||
  (b.model.aaIndex ?? -1) - (a.model.aaIndex ?? -1) ||
  a.model.id.localeCompare(b.model.id);

/**
 * Look at one role: accept the cheapest model that passes the quality and task checks
 * (against the original model), or say why none does. Routing uses the same check.
 */
export function evaluateRole(
  line: WorkloadLine,
  original: ModelPricing,
  role: Role,
  exclude: Set<string>,
  priceOf: (model: ModelPricing) => number,
  models: readonly ModelPricing[],
): DowngradeStep {
  const atRole = modelsInRole(original.provider, role, models).filter(
    (m) => !exclude.has(m.id) && m.qualityTier !== null,
  );
  if (atRole.length === 0) {
    return { role, result: "no_model", model: null, evidence: null, monthlyCost: null, note: `There is no other ${role} model to try.` };
  }

  const meetsQuality = atRole.filter((m) => TIER_RANK[m.qualityTier!] >= TIER_RANK[line.quality]);
  if (meetsQuality.length === 0) {
    return {
      role,
      result: "quality_below_requirement",
      model: null,
      evidence: null,
      monthlyCost: null,
      note: `No ${role} model meets your "${TIER_LABEL[line.quality]}" quality bar (${atRole.map((m) => `${m.name} is "${TIER_LABEL[m.qualityTier!]}"`).join(", ")}).`,
    };
  }

  const checked = meetsQuality.map((m) => ({ model: m, evidence: taskEvidence(line.taskType, original, m), price: priceOf(m) }));
  const fits = checked.filter((c) => c.evidence.status !== "too_low").sort(rankCandidates);
  if (fits.length === 0) {
    const closest = [...checked].sort((a, b) => b.evidence.candidateScore! - a.evidence.candidateScore!)[0];
    const e = closest.evidence;
    return {
      role,
      result: "task_score_too_low",
      model: closest.model,
      evidence: e,
      monthlyCost: closest.price,
      note: `${closest.model.name} scores ${e.candidateScore}% vs ${e.currentScore}% for ${original.name} on ${e.benchmark!.name}, the ${line.taskType} benchmark (${points(e.candidateScore! - e.currentScore!)} lower, more than the ${MAX_TASK_DROP_POINTS}-point limit).`,
    };
  }

  const best = fits[0];
  return {
    role,
    result: "accepted",
    model: best.model,
    evidence: best.evidence,
    monthlyCost: best.price,
    note: `${best.model.name} passes: it meets your quality bar, and ${best.evidence.status === "supported" ? "its task score is within the limit" : "its task fit is not verified"}.`,
  };
}

const KEEP_OUTCOME: Record<Exclude<DowngradeStep["result"], "accepted">, DowngradeOutcome> = {
  no_model: "keep_no_model_at_next_role",
  quality_below_requirement: "keep_quality_below_requirement",
  task_score_too_low: "keep_task_score_too_low",
};

/**
 * Pick the downgrade for a line. `priceOf` gives the monthly cost of the line on a model
 * at list price; `models` is only replaced in tests.
 */
export function chooseDowngrade(
  line: WorkloadLine,
  original: ModelPricing,
  priceOf: (model: ModelPricing) => number,
  models: readonly ModelPricing[] = MODELS,
): DowngradeDecision {
  const currentRole = roleOf(original);
  const roleIndex = ROLE_ORDER.indexOf(currentRole);
  const nextRole = ROLE_ORDER[roleIndex + 1] ?? null;
  const keep = (outcome: DowngradeOutcome, steps: DowngradeStep[], tradeoff: string): DowngradeDecision => ({
    outcome,
    currentRole,
    nextRole,
    target: null,
    finalRole: currentRole,
    steps,
    evidence: steps[0]?.result === "task_score_too_low" ? steps[0].evidence : null,
    confidence: null,
    tradeoff,
  });

  if (!nextRole) {
    return keep("keep_smallest_role", [], `${original.name} is already a small model, so there is no smaller role to move to.`);
  }

  // Walk down one role at a time, stopping at the first role where nothing passes.
  const steps: DowngradeStep[] = [];
  const tried = new Set([original.id]);
  for (const role of ROLE_ORDER.slice(roleIndex + 1)) {
    const step = evaluateRole(line, original, role, tried, priceOf, models);
    steps.push(step);
    if (step.result !== "accepted") break;
    tried.add(step.model!.id);
  }

  const accepted = steps.filter((s) => s.result === "accepted");
  const first = steps[0];
  if (accepted.length === 0) {
    return keep(KEEP_OUTCOME[first.result as keyof typeof KEEP_OUTCOME], steps, `${first.note} So the line stays on ${original.name}.`);
  }

  // The cheapest model reached. On a price tie, the larger (earlier) one wins.
  const originalPrice = priceOf(original);
  let pick: DowngradeStep | null = null;
  for (const step of accepted) {
    if (step.monthlyCost! < (pick?.monthlyCost ?? originalPrice)) pick = step;
  }
  if (!pick) {
    return keep(
      "keep_not_cheaper",
      steps,
      `No model below ${original.name} that passes the checks is cheaper for this workload, so the line stays on it.`,
    );
  }

  const path = accepted.slice(0, accepted.indexOf(pick) + 1);
  const confidence = path.every((s) => s.evidence!.status === "supported") ? "supported" : "uncertain";
  const stop = steps[steps.length - 1];
  const stopNote =
    stop.result === "accepted"
      ? ""
      : ` It goes no further than the ${pick.role} role. ${stop.note}`;
  const pathNote =
    confidence === "uncertain" && pick.evidence!.status === "supported"
      ? ` An earlier step on the way down was not verified, so the result is marked uncertain.`
      : "";

  return {
    outcome: "switch",
    currentRole,
    nextRole,
    target: pick.model,
    finalRole: pick.role,
    steps,
    evidence: pick.evidence,
    confidence,
    tradeoff: `${evidenceSentence(original, pick.model!, pick.evidence!)}${pathNote}${stopNote}`,
  };
}
