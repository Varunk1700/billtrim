/**
 * Shared helpers for the independent QA suite (src/qa). These tests were written from
 * the brief, PRICING_SOURCES.md, MODEL_TIERS.md and ARCHITECTURE.md, with every expected
 * number worked out by hand from the documented prices, not from the engine's output.
 */
import { expect } from "vitest";
import type { LineResult } from "@/lib/engine/cost";
import type { WorkloadLine } from "@/lib/workload/schema";

/** A line with no repeated prefix and nothing batchable, on Haiku 5.5 unless overridden. */
export function qaLine(overrides: Partial<WorkloadLine> = {}): WorkloadLine {
  return {
    id: "qa",
    label: "",
    provider: "anthropic",
    modelId: "claude-haiku-5-5",
    requestsPerMonth: 100_000,
    avgInputTokens: 2_000,
    avgOutputTokens: 500,
    taskType: "chat",
    quality: "good_enough",
    cachedPrefixShare: 0,
    batchableShare: 0,
    ...overrides,
  };
}

/** Money must match to within a billionth (relative), with no rounding inside the engine. */
export function expectMoney(actual: number, expected: number, label = "") {
  expect(Number.isFinite(actual), `${label} is not finite: ${actual}`).toBe(true);
  expect(Math.abs(actual - expected), `${label}: got ${actual}, expected ${expected}`).toBeLessThanOrEqual(
    1e-9 * Math.max(1, Math.abs(expected)),
  );
}

export type PricedLine = Extract<LineResult, { status: "ok" }>;

export function priced(result: LineResult): PricedLine {
  if (result.status !== "ok") throw new Error(`expected a priced line, got ${result.status}`);
  return result;
}

export function saving(result: PricedLine, lever: string): number {
  const found = result.levers.find((l) => l.lever === lever);
  if (!found) throw new Error(`no ${lever} lever in result`);
  return found.saving;
}

/** Monthly cost in USD of `requests` requests at the given per-1M-token prices. */
export const usd = (requests: number, tokensIn: number, priceIn: number, tokensOut: number, priceOut: number) =>
  (requests * (tokensIn * priceIn + tokensOut * priceOut)) / 1e6;
