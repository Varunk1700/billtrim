import type { Workload } from "../workload/schema";

/**
 * A made-up four-line workload. The landing intro and the "example report" link run the real
 * engine on it, so every figure they show is reproducible.
 */
export const EXAMPLE: Workload = {
  lines: [
    {
      id: "chat",
      label: "Support chat",
      provider: "anthropic",
      modelId: "claude-fable-5-2",
      requestsPerMonth: 40_000,
      avgInputTokens: 3_000,
      avgOutputTokens: 400,
      taskType: "chat",
      quality: "good_enough",
      cachedPrefixShare: 0.7,
      batchableShare: 0,
    },
    {
      id: "tags",
      label: "Ticket tagging",
      provider: "openai",
      modelId: "gpt-6.3-astra",
      requestsPerMonth: 200_000,
      avgInputTokens: 800,
      avgOutputTokens: 30,
      taskType: "classification",
      quality: "cheapest",
      cachedPrefixShare: 0.5,
      batchableShare: 1,
    },
    {
      id: "sum",
      label: "Nightly summaries",
      provider: "google",
      modelId: "gemini-4-carbon",
      requestsPerMonth: 30_000,
      avgInputTokens: 6_000,
      avgOutputTokens: 500,
      taskType: "summarisation",
      quality: "good_enough",
      cachedPrefixShare: 0,
      batchableShare: 1,
    },
    {
      id: "code",
      label: "Code review agent",
      provider: "anthropic",
      modelId: "claude-opus-5-5",
      requestsPerMonth: 8_000,
      avgInputTokens: 20_000,
      avgOutputTokens: 1_500,
      taskType: "code",
      quality: "frontier",
      cachedPrefixShare: 0.6,
      batchableShare: 0,
    },
  ],
};
