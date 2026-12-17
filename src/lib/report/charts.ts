import type { Lever, WorkloadResult } from "../engine/cost";
import type { Report } from "./report";

/**
 * Chart data for the results page, derived from the engine's own output. Nothing here
 * prices anything: every figure is a re-arrangement of numbers the engine returned, so
 * the charts can never disagree with the headline.
 */

export interface WaterfallStep {
  lever: Lever;
  /** Monthly USD this lever saved, across all priced lines. */
  saving: number;
  /** Monthly spend before and after this lever. */
  from: number;
  to: number;
  /** Share of the total monthly saving, 0..1 (0 when nothing was saved). */
  shareOfSaving: number;
  /** Share of today's monthly spend, 0..1. */
  shareOfCurrent: number;
}

/**
 * The bill stepping down lever by lever, in the order the engine applies them. Uses the
 * supported lever totals only, so unverified routing is never in it. The last step ends
 * at the optimised monthly cost, because the engine's lever savings telescope.
 */
export function waterfall(estimate: WorkloadResult): WaterfallStep[] {
  const { currentMonthly: current, monthlySaving } = estimate;
  return estimate.leverTotals.reduce<WaterfallStep[]>((steps, { lever, saving }) => {
    const from = steps.length ? steps[steps.length - 1].to : current;
    return [
      ...steps,
      {
        lever,
        saving,
        from,
        to: Math.max(0, from - saving),
        shareOfSaving: monthlySaving > 0 ? saving / monthlySaving : 0,
        shareOfCurrent: current > 0 ? saving / current : 0,
      },
    ];
  }, []);
}

export interface WorkloadBar {
  id: string;
  /** The line's label, or "Line n" in form order. */
  label: string;
  priced: boolean;
  /** Null for a line whose model is not in the price table. */
  currentModel: string | null;
  finalModel: string | null;
  current: number;
  optimised: number;
  saving: number;
  /** Share of today's total monthly spend, 0..1. */
  shareOfSpend: number;
}

/** One bar per workload line, biggest spend first; lines we could not price go last. */
export function workloadBars(report: Report): WorkloadBar[] {
  const bars = report.lines.map((l, i): WorkloadBar => {
    const label = l.line.label.trim() || `Line ${i + 1}`;
    if (l.result.status !== "ok") {
      return {
        id: l.line.id,
        label,
        priced: false,
        currentModel: null,
        finalModel: null,
        current: 0,
        optimised: 0,
        saving: 0,
        shareOfSpend: 0,
      };
    }
    const r = l.result;
    return {
      id: l.line.id,
      label,
      priced: true,
      currentModel: r.currentModel.name,
      finalModel: r.finalModel.name,
      current: r.currentMonthly,
      optimised: r.optimisedMonthly,
      saving: r.currentMonthly - r.optimisedMonthly,
      shareOfSpend: l.shareOfSpend,
    };
  });
  return bars.sort((a, b) => Number(b.priced) - Number(a.priced) || b.current - a.current);
}

export interface ModelSpend {
  id: string;
  name: string;
  provider: string;
  monthly: number;
  /** Workload lines on this model. */
  lines: number;
}

/** Monthly spend per model, today and after the recommendations, largest first. */
export function modelSpend(report: Report): { today: ModelSpend[]; after: ModelSpend[] } {
  const group = (pick: (r: Extract<Report["lines"][number]["result"], { status: "ok" }>) => [ModelSpend["id"], string, string, number]) => {
    const map = new Map<string, ModelSpend>();
    for (const { result } of report.lines) {
      if (result.status !== "ok") continue;
      const [id, name, provider, monthly] = pick(result);
      const row = map.get(id) ?? { id, name, provider, monthly: 0, lines: 0 };
      row.monthly += monthly;
      row.lines += 1;
      map.set(id, row);
    }
    return [...map.values()].sort((a, b) => b.monthly - a.monthly);
  };
  return {
    today: group((r) => [r.currentModel.id, r.currentModel.name, r.currentModel.provider, r.currentMonthly]),
    after: group((r) => [r.finalModel.id, r.finalModel.name, r.finalModel.provider, r.optimisedMonthly]),
  };
}

/** Round axis steps (1, 2, 2.5, 5 x 10^n) from zero up to at least max. */
export function niceTicks(max: number, target = 4): number[] {
  if (!(max > 0)) return [0];
  const raw = max / target;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw)!;
  const ticks: number[] = [];
  for (let v = 0; v < max + step * 0.999; v += step) ticks.push(Number(v.toPrecision(12)));
  return ticks;
}
