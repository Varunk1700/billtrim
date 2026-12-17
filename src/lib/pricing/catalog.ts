import type { Provider, QualityRequirement } from "../workload/schema";

/**
 * The price table. Every number here is copied from an official pricing page and
 * listed with its URL in PRICING_SOURCES.md; every role and quality tier comes from
 * MODEL_TIERS.md. catalog.test.ts fails if the code and those two documents disagree.
 *
 * All prices are USD per 1 million tokens.
 */

/**
 * Where a model sits in its provider's own lineup (flagship / mid / small), taken from
 * the provider's naming and positioning. The cost engine downgrades one role at a time.
 */
export type Role = "flagship" | "mid" | "small";

/** Roles from largest to smallest. A downgrade moves exactly one step along this list. */
export const ROLE_ORDER: readonly Role[] = ["flagship", "mid", "small"];

/** Quality tier, using the same values as the form's quality question. */
export type QualityTier = QualityRequirement;

export interface TokenRates {
  inputPerM: number;
  outputPerM: number;
  /** Price for input tokens read from the cache, or null if the model has no cache discount. */
  cachedInputPerM: number | null;
  /**
   * Price charged instead of the input price when tokens are written to the cache
   * (shortest cache lifetime). Null when cache writes cost the normal input price.
   */
  cacheWritePerM: number | null;
}

export interface LongContextRates {
  /** These rates apply when a request has more input tokens than this. */
  aboveInputTokens: number;
  standard: TokenRates;
  batch: TokenRates | null;
}

export interface ModelPricing {
  provider: Provider;
  /** The model id as written in PRICING_SOURCES.md. */
  id: string;
  name: string;
  /** Usually one role. DeepSeek Flash has two because DeepSeek sells only two models. */
  roles: readonly Role[];
  /** Null means "not tiered": a line can start on this model, but it is never suggested. */
  qualityTier: QualityTier | null;
  /** Artificial Analysis Intelligence Index (v5.0.2), or null if not scored. */
  aaIndex: number | null;
  standard: TokenRates;
  /** Batch API rates, or null if the provider offers no batch discount for this model. */
  batch: TokenRates | null;
  longContext: LongContextRates | null;
  sourceUrl: string;
  /** Date the price was checked, YYYY-MM-DD. */
  checked: string;
}

/**
 * Artificial Analysis index cut-offs for the quality tiers (see MODEL_TIERS.md).
 * A model needs at least this score to be in the tier.
 */
export const QUALITY_BANDS = { frontier: 55, good_enough: 25 } as const;

export function tierFromAaIndex(index: number): QualityTier {
  if (index >= QUALITY_BANDS.frontier) return "frontier";
  if (index >= QUALITY_BANDS.good_enough) return "good_enough";
  return "cheapest";
}

function rates(
  inputPerM: number,
  outputPerM: number,
  cachedInputPerM: number | null = null,
  cacheWritePerM: number | null = null,
): TokenRates {
  return { inputPerM, outputPerM, cachedInputPerM, cacheWritePerM };
}

/** The day every price in this table was last checked against the provider's page. */
export const CHECKED = "2026-12-15";
const OPENAI_URL = "https://developers.openai.com/api/docs/pricing";
const ANTHROPIC_URL = "https://platform.claude.com/docs/en/about-claude/pricing";
const GOOGLE_URL = "https://aistudio.google.com/docs/pricing";
const MISTRAL_URL = "https://docs.mistral.ai/inference/pricing";
const DEEPSEEK_URL = "https://api-docs.deepseek.com/quick_start/pricing";
const TOGETHER_URL = "https://www.together.ai/pricing";

type Entry = Omit<ModelPricing, "sourceUrl" | "checked" | "longContext"> & {
  longContext?: LongContextRates;
};

function fromSource(sourceUrl: string, entries: Entry[]): ModelPricing[] {
  return entries.map((entry) => ({
    ...entry,
    longContext: entry.longContext ?? null,
    sourceUrl,
    checked: CHECKED,
  }));
}

/** OpenAI: Batch is 50% off. GPT-6.x charges 1.25x input for a 30-minute cache write. */
const OPENAI = fromSource(OPENAI_URL, [
  {
    provider: "openai", id: "gpt-6.3-astra", name: "GPT-6.3 Astra", roles: ["flagship"],
    qualityTier: "frontier", aaIndex: 64,
    standard: rates(8, 40, 0.4, 10), batch: rates(4, 20, 0.2, 5),
    longContext: { aboveInputTokens: 272_000, standard: rates(16, 60, 0.8, 20), batch: rates(8, 30, 0.4, 10) },
  },
  {
    provider: "openai", id: "gpt-6.2-sol", name: "GPT-6.2 Sol", roles: ["mid"],
    qualityTier: "frontier", aaIndex: 57,
    standard: rates(2, 10, 0.1, 2.5), batch: rates(1, 5, 0.05, 1.25),
    longContext: { aboveInputTokens: 272_000, standard: rates(4, 15, 0.2, 5), batch: rates(2, 7.5, 0.1, 2.5) },
  },
  {
    provider: "openai", id: "gpt-6.1-terra", name: "GPT-6.1 Terra", roles: ["mid"],
    qualityTier: "good_enough", aaIndex: 51,
    standard: rates(1, 5, 0.05, 1.25), batch: rates(0.5, 2.5, 0.025, 0.625),
    longContext: { aboveInputTokens: 272_000, standard: rates(2, 7.5, 0.1, 2.5), batch: rates(1, 3.75, 0.05, 1.25) },
  },
  {
    provider: "openai", id: "gpt-6-luna", name: "GPT-6 Luna", roles: ["small"],
    qualityTier: "good_enough", aaIndex: 28,
    standard: rates(0.1, 0.5, 0.01, 0.125), batch: rates(0.05, 0.25, 0.005, 0.0625),
    longContext: { aboveInputTokens: 272_000, standard: rates(0.2, 0.75, 0.02, 0.25), batch: rates(0.1, 0.375, 0.01, 0.125) },
  },
  {
    provider: "openai", id: "gpt-5.5", name: "GPT-5.5", roles: ["flagship"], qualityTier: null, aaIndex: null,
    standard: rates(5, 30, 0.5), batch: rates(2.5, 15, 0.25),
    longContext: { aboveInputTokens: 272_000, standard: rates(10, 45, 1), batch: rates(5, 22.5, 0.5) },
  },
  {
    provider: "openai", id: "gpt-5.4", name: "GPT-5.4", roles: ["flagship"], qualityTier: null, aaIndex: null,
    standard: rates(2.5, 15, 0.25), batch: rates(1.25, 7.5, 0.13),
    longContext: { aboveInputTokens: 272_000, standard: rates(5, 22.5, 0.5), batch: rates(2.5, 11.25, 0.25) },
  },
  {
    provider: "openai", id: "gpt-5.4-mini", name: "GPT-5.4 mini", roles: ["small"], qualityTier: null, aaIndex: null,
    standard: rates(0.75, 4.5, 0.075), batch: rates(0.375, 2.25, 0.0375),
  },
  {
    provider: "openai", id: "gpt-5.4-nano", name: "GPT-5.4 nano", roles: ["small"], qualityTier: null, aaIndex: null,
    standard: rates(0.2, 1.25, 0.02), batch: rates(0.1, 0.625, 0.01),
  },
  {
    provider: "openai", id: "gpt-4o", name: "GPT-4o", roles: ["flagship"], qualityTier: null, aaIndex: null,
    standard: rates(2.5, 10, 1.25), batch: rates(1.25, 5),
  },
  {
    provider: "openai", id: "gpt-4o-mini", name: "GPT-4o mini", roles: ["small"], qualityTier: null, aaIndex: null,
    standard: rates(0.15, 0.6, 0.075), batch: rates(0.075, 0.3),
  },
]);

/**
 * Anthropic: Batch is 50% off. A 5-minute cache write costs 1.25x input. The pricing
 * page says cache multipliers stack with the Batch discount, so batch cache prices
 * are the standard cache prices halved.
 */
const ANTHROPIC = fromSource(ANTHROPIC_URL, [
  {
    provider: "anthropic", id: "claude-fable-5-2", name: "Claude Fable 5.2", roles: ["flagship"],
    qualityTier: "frontier", aaIndex: 65,
    standard: rates(8, 40, 0.2, 10), batch: rates(4, 20, 0.1, 5),
  },
  {
    provider: "anthropic", id: "claude-opus-5-5", name: "Claude Opus 5.5", roles: ["flagship"],
    qualityTier: "frontier", aaIndex: 59,
    standard: rates(4, 20, 0.2, 5), batch: rates(2, 10, 0.1, 2.5),
  },
  {
    provider: "anthropic", id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", roles: ["mid"],
    qualityTier: "frontier", aaIndex: 55,
    standard: rates(2, 10, 0.1, 2.5), batch: rates(1, 5, 0.05, 1.25),
  },
  {
    provider: "anthropic", id: "claude-sonnet-4-6", name: "Claude Sonnet 4.6", roles: ["mid"], qualityTier: null, aaIndex: null,
    standard: rates(3, 15, 0.3, 3.75), batch: rates(1.5, 7.5, 0.15, 1.875),
  },
  {
    provider: "anthropic", id: "claude-haiku-5-5", name: "Claude Haiku 5.5", roles: ["small"],
    qualityTier: "good_enough", aaIndex: 37,
    standard: rates(0.1, 0.5, 0.01, 0.125), batch: rates(0.05, 0.25, 0.005, 0.0625),
    longContext: {
      aboveInputTokens: 100_000,
      standard: rates(0.5, 2.5, 0.05, 0.625),
      batch: rates(0.25, 1.25, 0.025, 0.3125),
    },
  },
  {
    provider: "anthropic", id: "claude-haiku-4-5", name: "Claude Haiku 4.5", roles: ["small"], qualityTier: null, aaIndex: null,
    standard: rates(1, 5, 0.1, 1.25), batch: rates(0.5, 2.5, 0.05, 0.625),
  },
]);

/**
 * Google: Batch is 50% off. From 2027-01-12, Gemini 4 cache writes cost 1.25x input;
 * we use that rate because savings are projected forward. Gemini 3.8 Flash uses its
 * 2027-01-01 prices for the same reason. We assume implicit caching (no storage fee).
 */
const GOOGLE = fromSource(GOOGLE_URL, [
  {
    provider: "google", id: "gemini-4-carbon", name: "Gemini 4 Carbon", roles: ["flagship"],
    qualityTier: "frontier", aaIndex: 60,
    standard: rates(4, 20, 0.2, 5), batch: rates(2, 10, 0.1, 2.5),
  },
  {
    provider: "google", id: "gemini-4-neon", name: "Gemini 4 Neon", roles: ["flagship"],
    qualityTier: "frontier", aaIndex: 62,
    standard: rates(3, 15, 0.15, 3.75), batch: rates(1.5, 7.5, 0.075, 1.875),
  },
  {
    provider: "google", id: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen", roles: ["mid"],
    qualityTier: "good_enough", aaIndex: 54,
    standard: rates(1.5, 7.5, 0.075, 1.875), batch: rates(0.75, 3.75, 0.0375, 0.9375),
  },
  {
    provider: "google", id: "gemini-3.8-flash", name: "Gemini 3.8 Flash", roles: ["mid"],
    qualityTier: "good_enough", aaIndex: null,
    standard: rates(1.5, 7.5, 0.15), batch: rates(0.75, 3.75, 0.075),
  },
  {
    provider: "google", id: "gemini-3.5-flash-lite", name: "Gemini 3.5 Flash-Lite", roles: ["small"],
    qualityTier: "cheapest", aaIndex: 12,
    standard: rates(0.3, 2.5, 0.03), batch: rates(0.15, 1.25, 0.015),
  },
  {
    provider: "google", id: "gemini-3.1-flash-lite", name: "Gemini 3.1 Flash-Lite", roles: ["small"], qualityTier: null, aaIndex: null,
    standard: rates(0.25, 1.5, 0.025), batch: rates(0.125, 0.75, 0.0125),
  },
  {
    provider: "google", id: "gemini-2.5-flash-lite", name: "Gemini 2.5 Flash-Lite", roles: ["small"], qualityTier: null, aaIndex: null,
    standard: rates(0.1, 0.4, 0.01), batch: rates(0.05, 0.2, 0.01),
  },
  {
    provider: "google", id: "gemini-3.1-pro-preview", name: "Gemini 3.1 Pro (preview)", roles: ["flagship"], qualityTier: null, aaIndex: null,
    standard: rates(2, 12, 0.2), batch: rates(1, 6, 0.2),
    longContext: { aboveInputTokens: 200_000, standard: rates(4, 18, 0.4), batch: rates(2, 9, 0.4) },
  },
]);

/** Mistral: Batch is 50% off. Only Large 4 has a cached-input price. */
const MISTRAL = fromSource(MISTRAL_URL, [
  {
    provider: "mistral", id: "mistral-large-4", name: "Mistral Large 4", roles: ["flagship"],
    qualityTier: "good_enough", aaIndex: 26,
    standard: rates(0.7, 2.1, 0.07), batch: rates(0.35, 1.05, 0.035),
  },
  {
    provider: "mistral", id: "magistral-medium", name: "Magistral Medium", roles: ["mid"], qualityTier: null, aaIndex: null,
    standard: rates(2, 5), batch: rates(1, 2.5),
  },
  {
    provider: "mistral", id: "mistral-small-4", name: "Mistral Small 4", roles: ["mid"],
    qualityTier: "cheapest", aaIndex: 4,
    standard: rates(0.15, 0.6), batch: rates(0.075, 0.3),
  },
  {
    provider: "mistral", id: "magistral-small", name: "Magistral Small", roles: ["mid"], qualityTier: null, aaIndex: null,
    standard: rates(0.5, 1.5), batch: rates(0.25, 0.75),
  },
  {
    provider: "mistral", id: "ministral-3-14b", name: "Ministral 3 14B", roles: ["small"], qualityTier: null, aaIndex: null,
    standard: rates(0.2, 0.2), batch: rates(0.1, 0.1),
  },
  {
    provider: "mistral", id: "ministral-3-8b", name: "Ministral 3 8B", roles: ["small"],
    qualityTier: "cheapest", aaIndex: null,
    standard: rates(0.15, 0.15), batch: rates(0.075, 0.075),
  },
  {
    provider: "mistral", id: "ministral-3-3b", name: "Ministral 3 3B", roles: ["small"], qualityTier: null, aaIndex: null,
    standard: rates(0.1, 0.1), batch: rates(0.05, 0.05),
  },
]);

/** DeepSeek: peak prices (off-peak is half). Caching is automatic. No batch API. */
const DEEPSEEK = fromSource(DEEPSEEK_URL, [
  {
    provider: "deepseek", id: "deepseek-v4-pro", name: "DeepSeek V4 Pro", roles: ["flagship"],
    qualityTier: "cheapest", aaIndex: 23,
    standard: rates(1.32, 3.96, 0.044), batch: null,
  },
  {
    provider: "deepseek", id: "deepseek-flash", name: "DeepSeek V4.1 Flash", roles: ["mid", "small"],
    qualityTier: "good_enough", aaIndex: 41,
    standard: rates(0.3, 1.2, 0.006), batch: null,
  },
]);

/** Together AI: serverless prices. Its batch discount doesn't cover these models. */
const TOGETHER = fromSource(TOGETHER_URL, [
  {
    provider: "together", id: "moonshotai/Kimi-K3.1-Pro", name: "Kimi K3.1 Pro", roles: ["flagship"],
    qualityTier: "good_enough", aaIndex: 47,
    standard: rates(2, 10, 0.2), batch: null,
  },
  {
    provider: "together", id: "zai-org/GLM-5.3", name: "GLM-5.3", roles: ["mid"],
    qualityTier: "good_enough", aaIndex: null,
    standard: rates(1.26, 3.96, 0.234), batch: null,
  },
  {
    provider: "together", id: "Qwen/Qwen3.5-9B", name: "Qwen3.5 9B", roles: ["small"],
    qualityTier: "cheapest", aaIndex: null,
    standard: rates(0.17, 0.25), batch: null,
  },
]);

export const MODELS: readonly ModelPricing[] = [
  ...OPENAI,
  ...ANTHROPIC,
  ...GOOGLE,
  ...MISTRAL,
  ...DEEPSEEK,
  ...TOGETHER,
];

export function getModel(provider: Provider, id: string): ModelPricing | undefined {
  return MODELS.find((m) => m.provider === provider && m.id === id);
}

export function modelsFor(provider: Provider): ModelPricing[] {
  return MODELS.filter((m) => m.provider === provider);
}

/** The models a provider sells in one role. Only tiered models can be suggested. */
export function modelsInRole(
  provider: Provider,
  role: Role,
  models: readonly ModelPricing[] = MODELS,
): ModelPricing[] {
  return models.filter((m) => m.provider === provider && m.roles.includes(role));
}

/** The smallest role a model holds (DeepSeek Flash is both mid and small, so small). */
export function roleOf(model: ModelPricing): Role {
  return [...ROLE_ORDER].reverse().find((role) => model.roles.includes(role))!;
}

/**
 * The rates that apply to one request. Long-context rates replace the normal ones for
 * the whole request once its input passes the threshold (OpenAI states this for
 * GPT-6.3 Astra; we assume it for the rest). Returns null if batch is asked for but the
 * model has no batch price.
 */
export function ratesFor(
  model: ModelPricing,
  inputTokens: number,
  mode: "standard" | "batch" = "standard",
): TokenRates | null {
  const long = model.longContext;
  if (long && inputTokens > long.aboveInputTokens) {
    return mode === "batch" ? long.batch : long.standard;
  }
  return mode === "batch" ? model.batch : model.standard;
}
