import { describe, expect, it } from "vitest";
import { PROVIDERS, WorkloadLineSchema, WorkloadSchema } from "./schema";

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

  it("supports exactly the six providers, with Together as the open-weight host", () => {
    expect([...PROVIDERS]).toEqual([
      "openai",
      "anthropic",
      "google",
      "mistral",
      "deepseek",
      "together",
    ]);
    for (const provider of PROVIDERS) {
      expect(WorkloadLineSchema.safeParse({ ...validLine, provider }).success).toBe(true);
    }
  });

  it("no longer accepts groq as a provider", () => {
    const result = WorkloadLineSchema.safeParse({ ...validLine, provider: "groq" });
    expect(result.success).toBe(false);
  });

  it("accepts the Together model ids, which include an org prefix", () => {
    for (const modelId of ["moonshotai/Kimi-K3.1-Pro", "zai-org/GLM-5.3", "Qwen/Qwen3.5-9B"]) {
      const line = { ...validLine, provider: "together", modelId };
      expect(WorkloadLineSchema.safeParse(line).success).toBe(true);
    }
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
