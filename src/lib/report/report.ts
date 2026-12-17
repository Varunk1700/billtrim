import { compareModels, type LineComparison } from "../engine/compare";
import { estimateWorkload, type EstimateOptions, type LineResult, type WorkloadResult } from "../engine/cost";
import type { Workload, WorkloadLine } from "../workload/schema";

/**
 * Everything the results page shows, worked out once from a validated workload.
 * The page only formats it; no numbers are computed in components.
 */

/** Savings at or above this a month put Meterline front and centre (from the brief). */
export const METERLINE_THRESHOLD = 1000;
/** Savings below this a month are reported as "already efficient" (from the brief). */
export const EFFICIENT_THRESHOLD = 50;

export type Verdict =
  /** Big enough that committed capacity and a routing gateway are worth a call. */
  | "meterline"
  /** Worth doing, not worth a sales call. */
  | "worthwhile"
  /** Under $50 a month: say so plainly and offer price-drop alerts instead. */
  | "efficient";

export interface ReportLine {
  line: WorkloadLine;
  result: LineResult;
  /** Null for a line whose model isn't in the price table. */
  comparison: LineComparison | null;
  /** Share of the workload's current spend, 0..1. */
  shareOfSpend: number;
}

export interface Report {
  estimate: WorkloadResult;
  lines: ReportLine[];
  verdict: Verdict;
  /** Saving as a share of current spend, 0..1. */
  savingShare: number;
}

export function verdictFor(monthlySaving: number): Verdict {
  if (monthlySaving >= METERLINE_THRESHOLD) return "meterline";
  if (monthlySaving < EFFICIENT_THRESHOLD) return "efficient";
  return "worthwhile";
}

export function buildReport(workload: Workload, options: EstimateOptions = {}): Report {
  const estimate = estimateWorkload(workload, options);
  const lines = workload.lines.map((line, i): ReportLine => {
    const result = estimate.lines[i];
    const comparison = result.status === "ok" ? compareModels(line, result.currentModel, result.finalModel, result.downgrade) : null;
    const spend = result.status === "ok" ? result.currentMonthly : 0;
    return { line, result, comparison, shareOfSpend: estimate.currentMonthly > 0 ? spend / estimate.currentMonthly : 0 };
  });
  return {
    estimate,
    lines,
    verdict: verdictFor(estimate.monthlySaving),
    savingShare: estimate.currentMonthly > 0 ? estimate.monthlySaving / estimate.currentMonthly : 0,
  };
}
