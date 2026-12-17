import { MODELS, ROLE_ORDER, roleOf, type ModelPricing, type Role } from "../pricing/catalog";
import type { WorkloadLine } from "../workload/schema";
import { listPriceCost } from "./cost";
import { TIER_LABEL, TIER_RANK, taskEvidence, type DowngradeDecision, type TaskEvidence } from "./downgrade";

/**
 * The top three model options for one line, for the results page.
 *
 * An option is any rated model, from any provider, that meets the line's quality tier
 * and is not more than MAX_TASK_DROP_POINTS behind the line's current model on the
 * task benchmark. Options are priced at list price for the line (no caching, batch,
 * routing or discount), so they compare like for like, and sorted cheapest first.
 *
 * The comparison is wider than the recommendation on purpose: the downgrade only
 * suggests models from the same provider, one role at a time. When a cheaper option is
 * not the recommendation, its trade-off says why.
 */

export interface ModelOption {
  model: ModelPricing;
  role: Role;
  /** Monthly cost of the whole line on this model at list price. */
  monthlyCost: number;
  /** Change against the current model at list price; negative is cheaper. */
  changeVsCurrent: number;
  sameProvider: boolean;
  /** The model the engine recommends for this line. */
  recommended: boolean;
  evidence: TaskEvidence;
  /** One or two plain sentences: what you give up, and why it is or isn't the pick. */
  tradeoff: string;
}

export interface LineComparison {
  current: { model: ModelPricing; monthlyCost: number };
  /** Up to three options, cheapest first. Empty when nothing else meets the bar. */
  options: ModelOption[];
}

const ROLE_LABEL: Record<Role, string> = { flagship: "flagship", mid: "mid-tier", small: "small" };
const TASK_LABEL: Record<WorkloadLine["taskType"], string> = {
  chat: "chat",
  classification: "classification",
  summarisation: "summarisation",
  code: "code",
  rag: "RAG",
  agentic: "agentic",
};
const percent = (n: number) => `${Math.abs(Math.round(n * 100))}%`;

function evidenceSentence(e: TaskEvidence, current: ModelPricing, candidate: ModelPricing): string {
  if (e.status === "supported") {
    return `${e.benchmark!.name}: ${e.candidateScore}% vs ${e.currentScore}% for ${current.name}.`;
  }
  if (e.status === "no_benchmark") return `Not verified on a ${TASK_LABEL[e.task]} benchmark; based on its quality tier.`;
  const missing = e.currentScore === null ? current.name : candidate.name;
  return `No ${e.benchmark!.name} score for ${missing}, so not verified for ${TASK_LABEL[e.task]}.`;
}

function whyNotPicked(option: ModelPricing, recommended: ModelPricing, downgrade: DowngradeDecision): string {
  if (option.provider !== recommended.provider) {
    return "Cheaper than our pick, but on another provider: a new API and new prompts to test, so we only suggest it here.";
  }
  if (ROLE_ORDER.indexOf(roleOf(option)) > ROLE_ORDER.indexOf(downgrade.finalRole)) {
    return `Cheaper than our pick, but we step down one role at a time and stopped at the ${ROLE_LABEL[downgrade.finalRole]} role.`;
  }
  return "Cheaper than our pick at list price, but not the one our downgrade check chose: test it on your own prompts first.";
}

export function compareModels(
  line: WorkloadLine,
  current: ModelPricing,
  recommended: ModelPricing,
  downgrade: DowngradeDecision,
  models: readonly ModelPricing[] = MODELS,
): LineComparison {
  const currentCost = listPriceCost(line, current);
  const required = TIER_RANK[line.quality];

  const candidates = models
    .filter((m) => m !== current && m.qualityTier !== null && TIER_RANK[m.qualityTier] >= required)
    .map((model) => ({ model, evidence: taskEvidence(line.taskType, current, model), cost: listPriceCost(line, model) }))
    .filter((c) => c.evidence.status !== "too_low")
    .sort(
      (a, b) =>
        a.cost - b.cost ||
        Number(b.model === recommended) - Number(a.model === recommended) ||
        Number(b.model.provider === current.provider) - Number(a.model.provider === current.provider) ||
        a.model.name.localeCompare(b.model.name),
    );

  let top = candidates.slice(0, 3);
  // The recommendation is always in the table when it is a change.
  const pick = candidates.find((c) => c.model === recommended);
  if (pick && !top.includes(pick)) top = [...top.slice(0, 2), pick];

  const options = top.map(({ model, evidence, cost }): ModelOption => {
    const change = currentCost > 0 ? (cost - currentCost) / currentCost : 0;
    const price =
      change < 0 ? `${percent(change)} cheaper at list price.` : change > 0 ? `${percent(change)} more at list price.` : "Same list price.";
    const parts = [
      `${TIER_LABEL[model.qualityTier!][0].toUpperCase()}${TIER_LABEL[model.qualityTier!].slice(1)} tier, ${price}`,
      evidenceSentence(evidence, current, model),
    ];
    const pickCost = listPriceCost(line, recommended);
    if (model === recommended) parts.push("Our pick for this line.");
    else if (cost < pickCost) parts.push(whyNotPicked(model, recommended, downgrade));
    else if (model.provider !== current.provider) parts.push("On another provider, so switching means a new API and new prompts to test.");
    return {
      model,
      role: roleOf(model),
      monthlyCost: cost,
      changeVsCurrent: change,
      sameProvider: model.provider === current.provider,
      recommended: model === recommended,
      evidence,
      tradeoff: parts.join(" "),
    };
  });

  return { current: { model: current, monthlyCost: currentCost }, options };
}
