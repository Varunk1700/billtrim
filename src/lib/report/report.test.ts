import { describe, expect, it } from "vitest";
import type { Workload, WorkloadLine } from "../workload/schema";
import { EFFICIENT_THRESHOLD, METERLINE_THRESHOLD, buildReport, verdictFor } from "./report";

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
  cachedPrefixShare: 0,
  batchableShare: 0,
  ...over,
});

describe("results report", () => {
  it("puts Meterline forward from $1,000 a month and calls under $50 efficient", () => {
    expect(METERLINE_THRESHOLD).toBe(1000);
    expect(EFFICIENT_THRESHOLD).toBe(50);
    expect(verdictFor(1000)).toBe("meterline");
    expect(verdictFor(999.99)).toBe("worthwhile");
    expect(verdictFor(50)).toBe("worthwhile");
    expect(verdictFor(49.99)).toBe("efficient");
    expect(verdictFor(0)).toBe("efficient");
  });

  it("builds one report line per workload line, with a comparison and its share of spend", () => {
    const workload: Workload = {
      lines: [line({ id: "a" }), line({ id: "b", provider: "openai", modelId: "gpt-6-luna", taskType: "chat" })],
    };
    const r = buildReport(workload);
    expect(r.lines.map((l) => l.line.id)).toEqual(["a", "b"]);
    expect(r.lines.every((l) => l.comparison !== null)).toBe(true);
    expect(r.lines.reduce((s, l) => s + l.shareOfSpend, 0)).toBeCloseTo(1, 9);
    expect(r.verdict).toBe("meterline");
    expect(r.savingShare).toBeCloseTo(r.estimate.monthlySaving / r.estimate.currentMonthly, 9);
  });

  it("reports an already-efficient workload honestly, with no invented saving", () => {
    const r = buildReport({
      lines: [line({ provider: "mistral", modelId: "ministral-3-8b", quality: "cheapest", requestsPerMonth: 1000 })],
    });
    expect(r.estimate.monthlySaving).toBeLessThan(EFFICIENT_THRESHOLD);
    expect(r.verdict).toBe("efficient");
    expect(r.estimate.optimisedMonthly).toBeLessThanOrEqual(r.estimate.currentMonthly);
  });

  it("handles a workload with no spend without dividing by zero", () => {
    const r = buildReport({ lines: [line({ requestsPerMonth: 0 })] });
    expect(r.savingShare).toBe(0);
    expect(r.lines[0].shareOfSpend).toBe(0);
    expect(r.verdict).toBe("efficient");
  });
});
