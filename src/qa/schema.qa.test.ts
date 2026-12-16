import { describe, expect, it } from "vitest";
import { WorkloadLineSchema, WorkloadSchema } from "@/lib/workload/schema";

const valid = {
  id: "l1",
  provider: "openai",
  modelId: "gpt-6.2-sol",
  requestsPerMonth: 250_000,
  avgInputTokens: 1_200,
  avgOutputTokens: 300,
  taskType: "chat",
  quality: "good_enough",
  cachedPrefixShare: 0.25,
  batchableShare: 0.1,
};
const accepts = (line: object) => WorkloadLineSchema.safeParse(line).success;
const REQUIRED = Object.keys(valid);

describe("QA: workload line schema", () => {
  it("accepts a complete, valid line and defaults the label to an empty string", () => {
    const parsed = WorkloadLineSchema.parse(valid);
    expect(parsed.label).toBe("");
    expect(parsed.requestsPerMonth).toBe(250_000);
  });

  it.each(REQUIRED)("rejects a line with %s missing", (field) => {
    const line: Record<string, unknown> = { ...valid };
    delete line[field];
    expect(accepts(line)).toBe(false);
  });

  it.each(REQUIRED)("rejects a line with %s set to null", (field) => {
    expect(accepts({ ...valid, [field]: null })).toBe(false);
  });

  it("rejects numbers given as strings and other wrong types", () => {
    expect(accepts({ ...valid, requestsPerMonth: "250000" })).toBe(false);
    expect(accepts({ ...valid, avgInputTokens: "1200" })).toBe(false);
    expect(accepts({ ...valid, cachedPrefixShare: "0.25" })).toBe(false);
    expect(accepts({ ...valid, provider: 1 })).toBe(false);
    expect(accepts({ ...valid, modelId: 42 })).toBe(false);
    expect(accepts({ ...valid, quality: true })).toBe(false);
    expect(accepts({ ...valid, taskType: ["chat"] })).toBe(false);
  });

  it("rejects negative counts and shares", () => {
    for (const field of ["requestsPerMonth", "avgInputTokens", "avgOutputTokens"]) {
      expect(accepts({ ...valid, [field]: -1 }), field).toBe(false);
    }
    expect(accepts({ ...valid, cachedPrefixShare: -0.01 })).toBe(false);
    expect(accepts({ ...valid, batchableShare: -0.01 })).toBe(false);
  });

  it("accepts zero requests, zero tokens and zero shares", () => {
    expect(
      accepts({ ...valid, requestsPerMonth: 0, avgInputTokens: 0, avgOutputTokens: 0, cachedPrefixShare: 0, batchableShare: 0 }),
    ).toBe(true);
  });

  it("enforces the upper bounds exactly and rejects non-finite numbers", () => {
    expect(accepts({ ...valid, requestsPerMonth: 10_000_000_000 })).toBe(true);
    expect(accepts({ ...valid, requestsPerMonth: 10_000_000_001 })).toBe(false);
    expect(accepts({ ...valid, avgInputTokens: 2_000_000, avgOutputTokens: 2_000_000 })).toBe(true);
    expect(accepts({ ...valid, avgInputTokens: 2_000_001 })).toBe(false);
    expect(accepts({ ...valid, avgOutputTokens: 2_000_001 })).toBe(false);
    expect(accepts({ ...valid, requestsPerMonth: Infinity })).toBe(false);
    expect(accepts({ ...valid, requestsPerMonth: NaN })).toBe(false);
    expect(accepts({ ...valid, avgInputTokens: 1e308 })).toBe(false);
  });

  it("rejects fractional request and token counts", () => {
    expect(accepts({ ...valid, requestsPerMonth: 1.5 })).toBe(false);
    expect(accepts({ ...valid, avgInputTokens: 10.5 })).toBe(false);
    expect(accepts({ ...valid, avgOutputTokens: 0.1 })).toBe(false);
  });

  it("accepts exactly the six providers, in lower case", () => {
    for (const provider of ["openai", "anthropic", "google", "mistral", "deepseek", "together"]) {
      expect(accepts({ ...valid, provider }), provider).toBe(true);
    }
    for (const provider of ["groq", "OpenAI", "azure", "", "meta", "gemini"]) {
      expect(accepts({ ...valid, provider }), provider).toBe(false);
    }
  });

  it("accepts the six task types from the brief and nothing else", () => {
    for (const taskType of ["chat", "classification", "summarisation", "code", "rag", "agentic"]) {
      expect(accepts({ ...valid, taskType }), taskType).toBe(true);
    }
    for (const taskType of ["Chat", "classification/extraction", "summarization", "", "other"]) {
      expect(accepts({ ...valid, taskType }), taskType).toBe(false);
    }
  });

  it("accepts the three quality requirements and nothing else", () => {
    for (const quality of ["frontier", "good_enough", "cheapest"]) expect(accepts({ ...valid, quality })).toBe(true);
    for (const quality of ["Frontier", "good enough", "best", ""]) expect(accepts({ ...valid, quality })).toBe(false);
  });

  it("treats shares as 0..1, so a percentage like 60 is rejected", () => {
    expect(accepts({ ...valid, cachedPrefixShare: 1, batchableShare: 1 })).toBe(true);
    expect(accepts({ ...valid, cachedPrefixShare: 1.0000001 })).toBe(false);
    expect(accepts({ ...valid, batchableShare: 60 })).toBe(false);
  });

  it("rejects empty or blank ids and model ids", () => {
    expect(accepts({ ...valid, id: "" })).toBe(false);
    expect(accepts({ ...valid, modelId: "" })).toBe(false);
    // A model id of only spaces can never match a model, so it should be rejected up front.
    expect(accepts({ ...valid, modelId: "   " })).toBe(false);
    expect(accepts({ ...valid, id: "   " })).toBe(false);
  });

  it("trims the label and caps it at 80 characters", () => {
    expect(WorkloadLineSchema.parse({ ...valid, label: "  support bot  " }).label).toBe("support bot");
    expect(accepts({ ...valid, label: "x".repeat(80) })).toBe(true);
    expect(accepts({ ...valid, label: "x".repeat(81) })).toBe(false);
  });

  it("drops unknown fields instead of passing them through", () => {
    const parsed = WorkloadLineSchema.parse({ ...valid, apiKey: "sk-should-not-survive" }) as Record<string, unknown>;
    expect(parsed).not.toHaveProperty("apiKey");
  });
});

describe("QA: workload schema", () => {
  const line = (id: string) => ({ ...valid, id });

  it("needs between 1 and 20 lines", () => {
    expect(WorkloadSchema.safeParse({ lines: [] }).success).toBe(false);
    expect(WorkloadSchema.safeParse({ lines: [line("a")] }).success).toBe(true);
    expect(WorkloadSchema.safeParse({ lines: Array.from({ length: 20 }, (_, i) => line(`l${i}`)) }).success).toBe(true);
    expect(WorkloadSchema.safeParse({ lines: Array.from({ length: 21 }, (_, i) => line(`l${i}`)) }).success).toBe(false);
    expect(WorkloadSchema.safeParse({ lines: line("a") }).success).toBe(false);
    expect(WorkloadSchema.safeParse({}).success).toBe(false);
  });

  it("keeps several lines from different providers in order", () => {
    const parsed = WorkloadSchema.parse({
      lines: [line("a"), { ...line("b"), provider: "deepseek", modelId: "deepseek-flash" }, { ...line("c"), provider: "together", modelId: "Qwen/Qwen3.5-9B" }],
    });
    expect(parsed.lines.map((l) => `${l.id}:${l.provider}`)).toEqual(["a:openai", "b:deepseek", "c:together"]);
  });

  it("rejects a workload where one line is invalid", () => {
    expect(WorkloadSchema.safeParse({ lines: [line("a"), { ...line("b"), requestsPerMonth: -5 }] }).success).toBe(false);
  });

  it("rejects two lines with the same id, since results are reported per line", () => {
    expect(WorkloadSchema.safeParse({ lines: [line("same"), line("same")] }).success).toBe(false);
  });
});
