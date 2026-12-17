import { describe, expect, it } from "vitest";
import { LEVER_ORDER } from "../engine/cost";
import type { Workload, WorkloadLine } from "../workload/schema";
import { modelSpend, niceTicks, waterfall, workloadBars } from "./charts";
import { buildReport } from "./report";

const line = (over: Partial<WorkloadLine>): WorkloadLine => ({
  id: "l1",
  label: "",
  provider: "anthropic",
  modelId: "claude-fable-5-2",
  requestsPerMonth: 100_000,
  avgInputTokens: 2000,
  avgOutputTokens: 500,
  taskType: "rag",
  quality: "good_enough",
  cachedPrefixShare: 0.5,
  batchableShare: 0.5,
  ...over,
});

const MIXED: Workload = {
  lines: [
    line({ id: "a", label: "Support" }),
    line({ id: "b", provider: "openai", modelId: "gpt-6-luna", taskType: "classification", requestsPerMonth: 500_000 }),
    line({ id: "c", label: "Agent", modelId: "claude-opus-5-5", taskType: "agentic", quality: "frontier", requestsPerMonth: 5_000 }),
  ],
};

describe("waterfall chart data", () => {
  it("steps from today's spend to the optimised spend in lever order", () => {
    const { estimate } = buildReport(MIXED);
    const steps = waterfall(estimate);
    expect(steps.map((s) => s.lever)).toEqual([...LEVER_ORDER]);
    expect(steps[0].from).toBeCloseTo(estimate.currentMonthly, 9);
    expect(steps.at(-1)!.to).toBeCloseTo(estimate.optimisedMonthly, 6);
    for (let i = 1; i < steps.length; i++) expect(steps[i].from).toBe(steps[i - 1].to);
  });

  it("matches the engine's lever totals, so unverified routing never enters the chart", () => {
    const { estimate } = buildReport(MIXED);
    const steps = waterfall(estimate);
    expect(steps.map((s) => s.saving)).toEqual(estimate.leverTotals.map((l) => l.saving));
    expect(steps.reduce((sum, s) => sum + s.saving, 0)).toBeCloseTo(estimate.monthlySaving, 6);
    expect(steps.reduce((sum, s) => sum + s.shareOfSaving, 0)).toBeCloseTo(1, 9);
  });

  it("gives zero shares, not NaN, when nothing is saved or nothing is spent", () => {
    const empty = buildReport({ lines: [line({ provider: "deepseek", modelId: "not-a-model" })] });
    const steps = waterfall(empty.estimate);
    expect(steps.every((s) => s.saving === 0 && s.shareOfSaving === 0 && s.shareOfCurrent === 0)).toBe(true);
  });
});

describe("workload bar data", () => {
  it("sorts by today's spend, biggest first, and keeps each line's own figures", () => {
    const report = buildReport(MIXED);
    const bars = workloadBars(report);
    expect(bars).toHaveLength(3);
    for (let i = 1; i < bars.length; i++) expect(bars[i - 1].current).toBeGreaterThanOrEqual(bars[i].current);
    for (const bar of bars) {
      const l = report.lines.find((x) => x.line.id === bar.id)!;
      if (l.result.status !== "ok") throw new Error("expected a priced line");
      expect(bar.current).toBe(l.result.currentMonthly);
      expect(bar.optimised).toBe(l.result.optimisedMonthly);
      expect(bar.saving).toBeCloseTo(bar.current - bar.optimised, 9);
    }
    expect(bars.reduce((s, b) => s + b.shareOfSpend, 0)).toBeCloseTo(1, 9);
  });

  it("labels unnamed lines by form position and puts unpriced lines last", () => {
    const report = buildReport({ lines: [line({ id: "x", provider: "openai", modelId: "nope" }), line({ id: "y", label: "  " })] });
    const bars = workloadBars(report);
    expect(bars.map((b) => [b.id, b.label, b.priced])).toEqual([
      ["y", "Line 2", true],
      ["x", "Line 1", false],
    ]);
  });
});

describe("modelSpend and niceTicks", () => {
  it("groups spend by model, today and after, and keeps the totals", async () => {
    const { EXAMPLE } = await import("./example");
    const report = buildReport(EXAMPLE);
    const { today, after } = modelSpend(report);
    const sum = (rows: { monthly: number }[]) => rows.reduce((s, r) => s + r.monthly, 0);
    expect(sum(today)).toBeCloseTo(report.estimate.currentMonthly, 6);
    expect(sum(after)).toBeCloseTo(report.estimate.optimisedMonthly, 6);
    expect(today.map((r) => r.monthly)).toEqual([...today.map((r) => r.monthly)].sort((a, b) => b - a));
  });

  it("gives round ticks that reach the maximum", () => {
    expect(niceTicks(4412)).toEqual([0, 2000, 4000, 6000]);
    expect(niceTicks(0)).toEqual([0]);
    expect(niceTicks(9.5).at(-1)).toBeGreaterThanOrEqual(9.5);
  });
});
