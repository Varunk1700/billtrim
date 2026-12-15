import { describe, expect, it } from "vitest";
import { WorkloadLineSchema, WorkloadSchema } from "./schema";

const validLine = {
  id: "line-1",
  label: "Support bot",
  provider: "openai",
  modelId: "example-model",
  requestsPerMonth: 40_000,
  avgInputTokens: 1_500,
  avgOutputTokens: 300,
  taskType: "chat",
  quality: "good_enough",
  cachedPrefixShare: 0.6,
  batchableShare: 0,
};

describe("WorkloadLineSchema", () => {
  it("accepts a well-formed workload line", () => {
    expect(WorkloadLineSchema.safeParse(validLine).success).toBe(true);
  });

  it("rejects shares given as percentages instead of 0..1", () => {
    const result = WorkloadLineSchema.safeParse({ ...validLine, cachedPrefixShare: 60 });
    expect(result.success).toBe(false);
  });

  it("rejects an unknown provider", () => {
    const result = WorkloadLineSchema.safeParse({ ...validLine, provider: "acme-ai" });
    expect(result.success).toBe(false);
  });

  it("rejects negative or fractional request counts", () => {
    expect(WorkloadLineSchema.safeParse({ ...validLine, requestsPerMonth: -5 }).success).toBe(false);
    expect(WorkloadLineSchema.safeParse({ ...validLine, requestsPerMonth: 10.5 }).success).toBe(false);
  });
});

describe("WorkloadSchema", () => {
  it("requires at least one line", () => {
    expect(WorkloadSchema.safeParse({ lines: [] }).success).toBe(false);
  });
});
