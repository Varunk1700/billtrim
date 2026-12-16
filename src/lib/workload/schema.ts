import { z } from "zod";

/**
 * Shared vocabulary for a workload. The same schema validates three inputs:
 * the manual form, the LLM intake output, and the saved report. If the LLM
 * returns something this schema rejects, we fall back to the manual form.
 */

export const PROVIDERS = [
  "openai",
  "anthropic",
  "google",
  "mistral",
  "deepseek",
  "together", // Together AI: hosted open-weight models (Kimi, GLM, Qwen)
] as const;
export const ProviderSchema = z.enum(PROVIDERS);
export type Provider = z.infer<typeof ProviderSchema>;

export const TASK_TYPES = [
  "chat",
  "classification",
  "summarisation",
  "code",
  "rag",
  "agentic",
] as const;
export const TaskTypeSchema = z.enum(TASK_TYPES);
export type TaskType = z.infer<typeof TaskTypeSchema>;

export const QUALITY_REQUIREMENTS = ["frontier", "good_enough", "cheapest"] as const;
export const QualitySchema = z.enum(QUALITY_REQUIREMENTS);
export type QualityRequirement = z.infer<typeof QualitySchema>;

/** A share of traffic or input, expressed as 0..1 (not a percentage). */
const Share = z.number().min(0).max(1);

/** Upper bounds keep a typo (or a hostile input) from producing absurd numbers. */
const MAX_REQUESTS_PER_MONTH = 10_000_000_000;
const MAX_TOKENS_PER_REQUEST = 2_000_000;

export const WorkloadLineSchema = z.object({
  id: z.string().trim().min(1),
  label: z.string().trim().max(80).default(""),
  provider: ProviderSchema,
  /** Trimmed, so a blank id is rejected and stray spaces can't hide a known model. */
  modelId: z.string().trim().min(1),
  requestsPerMonth: z.number().int().min(0).max(MAX_REQUESTS_PER_MONTH),
  avgInputTokens: z.number().int().min(0).max(MAX_TOKENS_PER_REQUEST),
  avgOutputTokens: z.number().int().min(0).max(MAX_TOKENS_PER_REQUEST),
  taskType: TaskTypeSchema,
  quality: QualitySchema,
  /** Share of input tokens that are a repeated prefix (system prompt, shared context). */
  cachedPrefixShare: Share,
  /** Share of requests that can wait up to 24 hours (batch-eligible). */
  batchableShare: Share,
});
export type WorkloadLine = z.infer<typeof WorkloadLineSchema>;

export const WorkloadSchema = z.object({
  lines: z
    .array(WorkloadLineSchema)
    .min(1)
    .max(20)
    .superRefine((lines, ctx) => {
      // Results are reported per line id, so two lines can't share one.
      const seen = new Set<string>();
      lines.forEach((line, i) => {
        if (seen.has(line.id)) ctx.addIssue({ code: "custom", message: `Duplicate line id "${line.id}"`, path: [i, "id"] });
        seen.add(line.id);
      });
    }),
});
export type Workload = z.infer<typeof WorkloadSchema>;
