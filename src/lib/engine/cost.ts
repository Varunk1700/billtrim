import { getModel, ratesFor, type ModelPricing, type QualityTier } from "../pricing/catalog";
import type { Provider, TaskType, Workload, WorkloadLine } from "../workload/schema";
import { chooseDowngrade, type DowngradeDecision } from "./downgrade";
import { ROUTING_EVIDENCE, SIMPLE_SUBSETS, decideRouting, type RoutingDecision, type RoutingEvidence } from "./routing";

export type { PotentialRouting, RoutingDecision, RoutingOutcome } from "./routing";

/**
 * The cost engine. It is plain arithmetic over the price table, with no LLM involved.
 *
 * Each line goes through five levers in a fixed order. Every lever is a change to a
 * "scenario" (which model, which features are switched on), and its saving is
 *
 *     cost with every lever so far  minus  cost with this lever added.
 *
 * The total cost is recomputed from scratch at each step, so the savings telescope:
 * they always add up to exactly current minus optimised, and nothing is counted twice.
 * A lever that would not lower the cost is skipped and saves 0.
 */

export const LEVER_ORDER = ["downgrade", "caching", "batch", "routing", "committed"] as const;
export type Lever = (typeof LEVER_ORDER)[number];

// ---- Assumptions (also listed in ARCHITECTURE.md) ---------------------------------

/** Meterline's committed-use discount, from the brief. */
export const COMMITTED_DISCOUNT = 0.2;

/**
 * Assumed share of simple requests by task type. Estimates, not measured data; the
 * reasons are in routing.ts (SIMPLE_SUBSETS) and ARCHITECTURE.md.
 */
export const ROUTING_SHARE = Object.fromEntries(
  Object.entries(SIMPLE_SUBSETS).map(([task, subset]) => [task, subset.share]),
) as Record<TaskType, number>;

/**
 * Providers that cache repeated prefixes without the customer doing anything (OpenAI
 * prompt caching, Gemini implicit caching, DeepSeek context caching). Their current
 * cost already includes cache discounts, so caching is not a saving there. Anthropic,
 * Mistral and Together are treated as opt-in.
 */
export const AUTOMATIC_CACHING: Record<Provider, boolean> = {
  openai: true,
  anthropic: false,
  google: true,
  mistral: false,
  deepseek: true,
  together: false,
};

/**
 * How long a cached prefix lives. With steady traffic, the prefix is written again
 * once per lifetime, so a month has at most this many cache writes per model:
 * 30 days x 24 h x 60 min / lifetime. OpenAI's shortest paid write lasts 30 minutes;
 * everything else assumes 5 minutes.
 */
const CACHE_LIFETIME_MINUTES: Record<Provider, number> = {
  openai: 30,
  anthropic: 5,
  google: 5,
  mistral: 5,
  deepseek: 5,
  together: 5,
};
const MINUTES_PER_MONTH = 30 * 24 * 60;

// ---- Scenario costing --------------------------------------------------------------

interface Scenario {
  model: ModelPricing;
  caching: boolean;
  batch: boolean;
  routing: { model: ModelPricing; share: number } | null;
  committed: boolean;
}

/** Cost of `requests` requests on one model in one mode (standard or batch). */
function streamCost(
  line: WorkloadLine,
  model: ModelPricing,
  requests: number,
  mode: "standard" | "batch",
  cachingOn: boolean,
): number {
  if (requests === 0) return 0;
  const r = ratesFor(model, line.avgInputTokens, mode);
  if (!r) throw new Error(`${model.id} has no ${mode} price`);

  const input = line.avgInputTokens;
  const output = line.avgOutputTokens * r.outputPerM;
  const useCache = cachingOn && r.cachedInputPerM !== null && line.cachedPrefixShare > 0;

  if (!useCache) return (requests * (input * r.inputPerM + output)) / 1e6;

  const prefix = input * line.cachedPrefixShare;
  const fresh = input - prefix;
  const writes = Math.min(requests, MINUTES_PER_MONTH / CACHE_LIFETIME_MINUTES[model.provider]);
  const writePrice = r.cacheWritePerM ?? r.inputPerM;
  return (
    (requests * (fresh * r.inputPerM + output) +
      writes * prefix * writePrice +
      (requests - writes) * prefix * r.cachedInputPerM!) /
    1e6
  );
}

/**
 * Cost of the requests that one model serves, split into batch and standard. Each stream
 * keeps its own cache. Where caching is automatic it is always on. Where it is opt-in,
 * a team only switches it on for a stream if that stream gets cheaper: a small routed
 * stream can have so few requests that nearly all of them are cache writes.
 */
function modelCost(line: WorkloadLine, model: ModelPricing, requests: number, s: Scenario): number {
  const automatic = AUTOMATIC_CACHING[model.provider];
  const stream = (n: number, mode: "standard" | "batch") => {
    const plain = streamCost(line, model, n, mode, automatic);
    return s.caching && !automatic ? Math.min(plain, streamCost(line, model, n, mode, true)) : plain;
  };
  const canBatch = s.batch && ratesFor(model, line.avgInputTokens, "batch") !== null;
  const batchRequests = canBatch ? requests * line.batchableShare : 0;
  return stream(requests - batchRequests, "standard") + stream(batchRequests, "batch");
}

function scenarioCost(line: WorkloadLine, s: Scenario): number {
  const routed = s.routing ? line.requestsPerMonth * s.routing.share : 0;
  let cost = modelCost(line, s.model, line.requestsPerMonth - routed, s);
  if (s.routing) cost += modelCost(line, s.routing.model, routed, s);
  return s.committed ? cost * (1 - COMMITTED_DISCOUNT) : cost;
}

// ---- Lever choices -----------------------------------------------------------------

/** Cost of a line on a model at list price, with no levers. Used to compare models. */
export function listPriceCost(line: WorkloadLine, model: ModelPricing): number {
  return scenarioCost(line, { model, caching: false, batch: false, routing: null, committed: false });
}

/** The one-role-step downgrade for a line (see downgrade.ts for the rules). */
export function downgradeFor(line: WorkloadLine, current: ModelPricing): DowngradeDecision {
  return chooseDowngrade(line, current, (model) => listPriceCost(line, model));
}

// ---- Results -----------------------------------------------------------------------

export interface LeverResult {
  lever: Lever;
  /** Monthly USD saved by this lever. Never negative. */
  saving: number;
  applied: boolean;
}

export type LineResult =
  | {
      status: "ok";
      lineId: string;
      currentModel: ModelPricing;
      finalModel: ModelPricing;
      /** Why the model did or didn't change: roles, tiers, task evidence and trade-off. */
      downgrade: DowngradeDecision;
      routing: { model: ModelPricing; share: number } | null;
      /** Why requests were or weren't routed to a small model, for the results page. */
      routingDecision: RoutingDecision;
      currentMonthly: number;
      optimisedMonthly: number;
      levers: LeverResult[];
      reason: string;
    }
  | { status: "unknown_model"; lineId: string; provider: Provider; modelId: string };

const pct = (share: number) => `${Math.round(share * 100)}%`;
const usd = (n: number) => `$${n < 1 ? n.toFixed(3) : n.toFixed(2)}`;
const TIER_LABEL: Record<QualityTier, string> = {
  frontier: "frontier",
  good_enough: "good enough",
  cheapest: "cheapest that works",
};

function reasonFor(line: WorkloadLine, result: Extract<LineResult, { status: "ok" }>): string {
  const top = [...result.levers].sort((a, b) => b.saving - a.saving)[0];
  if (!top || top.saving <= 0) {
    return `${result.currentModel.name} is already the cheapest option that meets your quality bar, and no other lever applies.`;
  }
  const final = result.finalModel;
  switch (top.lever) {
    case "downgrade": {
      const unverified = result.downgrade.confidence === "uncertain" ? `, though this is not verified on a ${line.taskType} benchmark` : "";
      return `Switch from ${result.currentModel.name} to ${final.name}, which meets your "${TIER_LABEL[line.quality]}" quality bar at a lower price${unverified}.`;
    }
    case "caching": {
      const r = ratesFor(final, line.avgInputTokens, "standard")!;
      return `Cache the repeated ${pct(line.cachedPrefixShare)} of each prompt: cached input on ${final.name} costs ${usd(r.cachedInputPerM!)} instead of ${usd(r.inputPerM)} per 1M tokens.`;
    }
    case "batch":
      return `Send the ${pct(line.batchableShare)} of requests that can wait 24 hours to the Batch API at half price.`;
    case "routing":
      return `Route an estimated ${pct(result.routing!.share)} of easy ${line.taskType} requests to ${result.routing!.model.name}.`;
    case "committed":
      return `The main saving here is Meterline's ${pct(COMMITTED_DISCOUNT)} committed-use discount.`;
  }
}

export interface EstimateOptions {
  /** Evidence for routing simple requests. Tests pass made-up evidence here; the app uses the real table. */
  routingEvidence?: RoutingEvidence;
}

export function estimateLine(line: WorkloadLine, options: EstimateOptions = {}): LineResult {
  const current = getModel(line.provider, line.modelId);
  if (!current) {
    return { status: "unknown_model", lineId: line.id, provider: line.provider, modelId: line.modelId };
  }

  const downgrade = downgradeFor(line, current);
  const decided: { routing?: RoutingDecision } = {};
  const steps: Record<Lever, (s: Scenario) => Scenario> = {
    downgrade: (s) => ({ ...s, model: downgrade.target ?? s.model }),
    caching: (s) => ({ ...s, caching: true }),
    batch: (s) => ({ ...s, batch: true }),
    routing: (s) => {
      const evidence = options.routingEvidence ?? ROUTING_EVIDENCE;
      const share = evidence.subsets[line.taskType].share;
      const potentialOf = (m: ModelPricing) => {
        const routed: Scenario = { ...s, routing: { model: m, share } };
        return {
          routingStepSaving: scenarioCost(line, s) - scenarioCost(line, routed),
          optimisedMonthlyReduction: scenarioCost(line, finish(s)) - scenarioCost(line, finish(routed)),
        };
      };
      const d = decideRouting(line, current, s.model, (m) => listPriceCost(line, m), potentialOf, evidence);
      decided.routing = d;
      return { ...s, routing: d.counted ? { model: d.model!, share: d.share } : null };
    },
    committed: (s) => ({ ...s, committed: true }),
  };

  /** Apply the levers after routing, each only if it lowers the cost, as the main loop does. */
  const finish = (start: Scenario) =>
    LEVER_ORDER.slice(LEVER_ORDER.indexOf("routing") + 1).reduce((s, lever) => {
      const next = steps[lever](s);
      return scenarioCost(line, next) < scenarioCost(line, s) ? next : s;
    }, start);

  let scenario: Scenario = { model: current, caching: false, batch: false, routing: null, committed: false };
  let cost = scenarioCost(line, scenario);
  const currentMonthly = cost;
  const levers: LeverResult[] = [];

  for (const lever of LEVER_ORDER) {
    const next = steps[lever](scenario);
    const nextCost = scenarioCost(line, next);
    if (nextCost < cost) {
      levers.push({ lever, saving: cost - nextCost, applied: true });
      scenario = next;
      cost = nextCost;
    } else {
      levers.push({ lever, saving: 0, applied: false });
    }
  }

  let routing = decided.routing!;
  if (routing.counted && !scenario.routing) {
    routing = {
      ...routing,
      outcome: "not_cheaper",
      counted: false,
      simpleRequests: null,
      remainingRequests: { model: scenario.model, share: 1 },
      note: `Routing is off: ${routing.model!.name} passes the checks, but routing to it would not lower the cost of this line.`,
    };
  }

  const result: Extract<LineResult, { status: "ok" }> = {
    status: "ok",
    lineId: line.id,
    currentModel: current,
    finalModel: scenario.model,
    downgrade,
    routing: scenario.routing,
    routingDecision: routing,
    currentMonthly,
    optimisedMonthly: cost,
    levers,
    reason: "",
  };
  result.reason = reasonFor(line, result);
  return result;
}

export interface WorkloadResult {
  lines: LineResult[];
  currentMonthly: number;
  optimisedMonthly: number;
  monthlySaving: number;
  annualSaving: number;
  /** Total saving per lever across all priced lines, in lever order. Adds up to monthlySaving. */
  leverTotals: { lever: Lever; saving: number }[];
  /**
   * Savings we could not verify, kept apart from everything above: they are not in
   * optimisedMonthly, monthlySaving, annualSaving or leverTotals. Today this is routing
   * of simple requests with no benchmark evidence behind it.
   */
  unverified: UnverifiedSavings;
}

export interface UnverifiedSavings {
  /** Further monthly saving if every unverified routing held. Adds to monthlySaving without overlap. */
  monthly: number;
  annual: number;
  lines: {
    lineId: string;
    /** Model handling the simple requests, and model keeping the rest. */
    simpleRequests: { model: ModelPricing; share: number };
    remainingRequests: { model: ModelPricing; share: number };
    monthly: number;
    /** Which evidence is missing. */
    uncertainBecause: string;
    note: string;
  }[];
}

export function estimateWorkload(workload: Workload, options: EstimateOptions = {}): WorkloadResult {
  const lines = workload.lines.map((line) => estimateLine(line, options));
  const priced = lines.filter((l): l is Extract<LineResult, { status: "ok" }> => l.status === "ok");
  const currentMonthly = priced.reduce((sum, l) => sum + l.currentMonthly, 0);
  const optimisedMonthly = priced.reduce((sum, l) => sum + l.optimisedMonthly, 0);
  const leverTotals = LEVER_ORDER.map((lever) => ({
    lever,
    saving: priced.reduce((sum, l) => sum + l.levers.find((x) => x.lever === lever)!.saving, 0),
  }));
  const monthlySaving = currentMonthly - optimisedMonthly;
  const unverifiedLines = priced.flatMap((l) => {
    const d = l.routingDecision;
    if (d.outcome !== "unverified" || !d.potential || d.potential.optimisedMonthlyReduction <= 0) return [];
    const { simpleRequests, remainingRequests, optimisedMonthlyReduction } = d.potential;
    return [{ lineId: l.lineId, simpleRequests, remainingRequests, monthly: optimisedMonthlyReduction, uncertainBecause: d.uncertainBecause!, note: d.note }];
  });
  const unverifiedMonthly = unverifiedLines.reduce((sum, l) => sum + l.monthly, 0);
  return {
    lines,
    currentMonthly,
    optimisedMonthly,
    monthlySaving,
    annualSaving: monthlySaving * 12,
    leverTotals,
    unverified: { monthly: unverifiedMonthly, annual: unverifiedMonthly * 12, lines: unverifiedLines },
  };
}
