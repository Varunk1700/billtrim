import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TASK_SCORES } from "@/lib/pricing/benchmarks";
import { MODELS, getModel, ratesFor, type ModelPricing } from "@/lib/pricing/catalog";
import { PROVIDERS, type Provider } from "@/lib/workload/schema";

const SIX: Provider[] = ["openai", "anthropic", "google", "mistral", "deepseek", "together"];
const m = (provider: Provider, id: string) => {
  const found = getModel(provider, id);
  if (!found) throw new Error(`${provider}/${id} missing from catalog`);
  return found;
};

/** Cached-input prices, copied by hand from the "Cached input" / "Cache read" notes in PRICING_SOURCES.md. */
const DOC_CACHED: Record<string, number | null> = {
  "openai/gpt-6.3-astra": 0.4, "openai/gpt-6.2-sol": 0.1, "openai/gpt-6.1-terra": 0.05, "openai/gpt-6-luna": 0.01,
  "openai/gpt-5.5": 0.5, "openai/gpt-5.4": 0.25, "openai/gpt-5.4-mini": 0.075, "openai/gpt-5.4-nano": 0.02,
  "openai/gpt-4o": 1.25, "openai/gpt-4o-mini": 0.075,
  "anthropic/claude-fable-5-2": 0.2, "anthropic/claude-opus-5-5": 0.2, "anthropic/claude-sonnet-5-5": 0.1,
  "anthropic/claude-sonnet-4-6": 0.3, "anthropic/claude-haiku-5-5": 0.01, "anthropic/claude-haiku-4-5": 0.1,
  "google/gemini-4-carbon": 0.2, "google/gemini-4-neon": 0.15, "google/gemini-4-hydrogen": 0.075,
  "google/gemini-3.8-flash": 0.15, "google/gemini-3.5-flash-lite": 0.03, "google/gemini-3.1-flash-lite": 0.025,
  "google/gemini-2.5-flash-lite": 0.01, "google/gemini-3.1-pro-preview": 0.2,
  "mistral/mistral-large-4": 0.07, "mistral/magistral-medium": null, "mistral/mistral-small-4": null,
  "mistral/magistral-small": null, "mistral/ministral-3-14b": null, "mistral/ministral-3-8b": null, "mistral/ministral-3-3b": null,
  "deepseek/deepseek-v4-pro": 0.044, "deepseek/deepseek-flash": 0.006,
  "together/moonshotai/Kimi-K3.1-Pro": 0.2, "together/zai-org/GLM-5.3": 0.234, "together/Qwen/Qwen3.5-9B": null,
};

/** Cache-write prices from the docs: 1.25x input for GPT-6.x, every Anthropic model and Gemini 4. */
const DOC_WRITE: Record<string, number> = {
  "openai/gpt-6.3-astra": 10, "openai/gpt-6.2-sol": 2.5, "openai/gpt-6.1-terra": 1.25, "openai/gpt-6-luna": 0.125,
  "anthropic/claude-fable-5-2": 10, "anthropic/claude-opus-5-5": 5, "anthropic/claude-sonnet-5-5": 2.5,
  "anthropic/claude-sonnet-4-6": 3.75, "anthropic/claude-haiku-5-5": 0.125, "anthropic/claude-haiku-4-5": 1.25,
  "google/gemini-4-carbon": 5, "google/gemini-4-neon": 3.75, "google/gemini-4-hydrogen": 1.875,
};

/** Long-context rates from the docs: [threshold, input, output] (standard tier). */
const DOC_LONG: Record<string, [number, number, number]> = {
  "openai/gpt-6.3-astra": [272_000, 16, 60], "openai/gpt-6.2-sol": [272_000, 4, 15],
  "openai/gpt-6.1-terra": [272_000, 2, 7.5], "openai/gpt-6-luna": [272_000, 0.2, 0.75],
  "openai/gpt-5.5": [272_000, 10, 45], "openai/gpt-5.4": [272_000, 5, 22.5],
  "anthropic/claude-haiku-5-5": [100_000, 0.5, 2.5],
  "google/gemini-3.1-pro-preview": [200_000, 4, 18],
};

const key = (model: ModelPricing) => `${model.provider}/${model.id}`;

describe("QA: providers and roles", () => {
  it("covers exactly the six providers, each with models", () => {
    expect([...PROVIDERS].sort()).toEqual([...SIX].sort());
    for (const p of SIX) expect(MODELS.filter((x) => x.provider === p).length, p).toBeGreaterThan(0);
    for (const x of MODELS) expect(SIX, x.id).toContain(x.provider);
  });

  it("gives every provider exactly the three roles flagship, mid and small, each with a model that can be recommended", () => {
    for (const p of SIX) {
      const models = MODELS.filter((x) => x.provider === p);
      const roles = new Set(models.flatMap((x) => [...x.roles]));
      expect([...roles].sort(), p).toEqual(["flagship", "mid", "small"]);
      for (const role of ["flagship", "mid", "small"] as const) {
        const recommendable = models.filter((x) => x.roles.includes(role) && x.qualityTier !== null);
        expect(recommendable.length, `${p} ${role}`).toBeGreaterThan(0);
      }
    }
  });

  it("has no duplicate or blank model ids", () => {
    const keys = MODELS.map(key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const x of MODELS) expect(x.id.trim(), key(x)).toBe(x.id);
  });
});

describe("QA: prices", () => {
  it("gives every model a positive, finite input and output price", () => {
    for (const x of MODELS) {
      for (const v of [x.standard.inputPerM, x.standard.outputPerM]) {
        expect(Number.isFinite(v) && v > 0, key(x)).toBe(true);
      }
    }
  });

  it("matches every documented cached-input price, and has none where the docs list none", () => {
    expect(Object.keys(DOC_CACHED).sort()).toEqual(MODELS.map(key).sort());
    for (const x of MODELS) expect(x.standard.cachedInputPerM, key(x)).toBe(DOC_CACHED[key(x)]);
  });

  it("charges cache writes only where documented, at 1.25x input", () => {
    for (const x of MODELS) {
      const doc = DOC_WRITE[key(x)] ?? null;
      expect(x.standard.cacheWritePerM, key(x)).toBe(doc);
      if (doc !== null) expect(doc, key(x)).toBeCloseTo(x.standard.inputPerM * 1.25, 12);
    }
  });

  it("never prices a cache read at or above the input price", () => {
    for (const x of MODELS) {
      for (const r of [x.standard, x.batch, x.longContext?.standard, x.longContext?.batch]) {
        if (r && r.cachedInputPerM !== null) expect(r.cachedInputPerM, key(x)).toBeLessThan(r.inputPerM);
      }
    }
  });

  it("halves input and output for Batch at OpenAI, Anthropic, Google and Mistral", () => {
    for (const x of MODELS.filter((y) => ["openai", "anthropic", "google", "mistral"].includes(y.provider))) {
      expect(x.batch, key(x)).not.toBeNull();
      expect(x.batch!.inputPerM, key(x)).toBeCloseTo(x.standard.inputPerM / 2, 12);
      expect(x.batch!.outputPerM, key(x)).toBeCloseTo(x.standard.outputPerM / 2, 12);
    }
  });

  it("offers no Batch price where the provider has none (DeepSeek, Together)", () => {
    for (const x of MODELS.filter((y) => y.provider === "deepseek" || y.provider === "together")) {
      expect(x.batch, key(x)).toBeNull();
      expect(ratesFor(x, 1_000, "batch"), key(x)).toBeNull();
    }
  });

  it("stacks Anthropic cache prices with the Batch discount", () => {
    for (const x of MODELS.filter((y) => y.provider === "anthropic")) {
      expect(x.batch!.cachedInputPerM, key(x)).toBeCloseTo(x.standard.cachedInputPerM! / 2, 12);
      expect(x.batch!.cacheWritePerM, key(x)).toBeCloseTo(x.standard.cacheWritePerM! / 2, 12);
    }
  });

  it("follows the documented Batch cache exceptions", () => {
    expect(m("openai", "gpt-4o").batch!.cachedInputPerM).toBeNull();
    expect(m("openai", "gpt-4o-mini").batch!.cachedInputPerM).toBeNull();
    expect(m("openai", "gpt-5.4").batch!.cachedInputPerM).toBe(0.13);
    expect(m("google", "gemini-2.5-flash-lite").batch!.cachedInputPerM).toBe(0.01);
    expect(m("google", "gemini-3.1-pro-preview").batch!.cachedInputPerM).toBe(0.2);
    expect(m("google", "gemini-4-carbon").batch!.cachedInputPerM).toBe(0.1);
    expect(m("mistral", "mistral-large-4").batch!.cachedInputPerM).toBe(0.035);
  });

  it("has long-context rates exactly where documented, with Batch at half", () => {
    for (const x of MODELS) {
      const doc = DOC_LONG[key(x)];
      if (!doc) {
        expect(x.longContext, key(x)).toBeNull();
        continue;
      }
      const [threshold, input, output] = doc;
      expect(x.longContext!.aboveInputTokens, key(x)).toBe(threshold);
      expect(x.longContext!.standard.inputPerM, key(x)).toBe(input);
      expect(x.longContext!.standard.outputPerM, key(x)).toBe(output);
      expect(x.longContext!.batch!.inputPerM, key(x)).toBeCloseTo(input / 2, 12);
      expect(x.longContext!.batch!.outputPerM, key(x)).toBeCloseTo(output / 2, 12);
    }
  });

  it("switches to long-context rates only above the threshold", () => {
    const haiku = m("anthropic", "claude-haiku-5-5");
    expect(ratesFor(haiku, 100_000)!.inputPerM).toBe(0.1);
    expect(ratesFor(haiku, 100_001)!.inputPerM).toBe(0.5);
    const astra = m("openai", "gpt-6.3-astra");
    expect(ratesFor(astra, 272_000)!.inputPerM).toBe(8);
    expect(ratesFor(astra, 272_001)!.inputPerM).toBe(16);
    expect(ratesFor(astra, 272_001, "batch")!.inputPerM).toBe(8);
    const pro = m("google", "gemini-3.1-pro-preview");
    expect(ratesFor(pro, 200_001)!.outputPerM).toBe(18);
    expect(ratesFor(pro, 200_001, "batch")!.outputPerM).toBe(9);
    // A model with no long-context surcharge keeps its rate at any size.
    expect(ratesFor(m("anthropic", "claude-sonnet-5-5"), 1_000_000)!.inputPerM).toBe(2);
  });

  it("reports unknown and mismatched models as missing", () => {
    expect(getModel("openai", "gpt-7")).toBeUndefined();
    expect(getModel("openai", "claude-fable-5-2")).toBeUndefined();
    expect(getModel("anthropic", "Claude-Fable-5-2")).toBeUndefined();
  });
});

describe("QA: quality tiers and benchmarks", () => {
  // Bands from MODEL_TIERS.md: 55+ frontier, 25-54 good_enough, below 25 cheapest.
  const band = (index: number) => (index >= 55 ? "frontier" : index >= 25 ? "good_enough" : "cheapest");

  it("puts every scored model in the band its Artificial Analysis index implies", () => {
    for (const x of MODELS.filter((y) => y.aaIndex !== null)) expect(x.qualityTier, key(x)).toBe(band(x.aaIndex!));
  });

  it("only tiers unscored models that MODEL_TIERS.md places with vendor evidence", () => {
    const vendorPlaced = ["google/gemini-3.8-flash", "mistral/ministral-3-8b", "together/zai-org/GLM-5.3", "together/Qwen/Qwen3.5-9B"];
    const unscoredTiered = MODELS.filter((x) => x.qualityTier !== null && x.aaIndex === null).map(key);
    expect(unscoredTiered.sort()).toEqual(vendorPlaced.sort());
  });

  it("never gives an untiered (legacy) model an index score", () => {
    for (const x of MODELS.filter((y) => y.qualityTier === null)) expect(x.aaIndex, key(x)).toBeNull();
  });

  it("keeps task benchmark scores between 0 and 100 and tied to real, tiered models", () => {
    for (const [k, entry] of Object.entries(TASK_SCORES)) {
      const model = MODELS.find((x) => key(x) === k);
      expect(model, k).toBeDefined();
      expect(model!.qualityTier, k).not.toBeNull();
      for (const v of Object.values(entry.scores)) expect(v >= 0 && v <= 100, `${k} ${v}`).toBe(true);
    }
  });
});

describe("QA: catalogue vs PRICING_SOURCES.md (independent parser)", () => {
  const doc = readFileSync(new URL("../../PRICING_SOURCES.md", import.meta.url), "utf8");
  const HEADERS: Record<string, Provider> = {
    "## OpenAI": "openai",
    "## Anthropic": "anthropic",
    "## Google (Gemini)": "google",
    "## Mistral": "mistral",
    "## DeepSeek": "deepseek",
    "## Together AI (hosted open-weight)": "together",
  };
  const entries: { provider: Provider; id: string; roles: string; input: number; output: number; url: string; date: string }[] = [];
  let provider: Provider | null = null;
  for (const raw of doc.split(/\r?\n/)) {
    if (raw.startsWith("## ")) provider = HEADERS[raw.trim()] ?? null;
    if (!provider || !raw.startsWith("- ")) continue;
    const id = raw.slice(2).split(/[ :]/)[0];
    const roles = /\[([^\]]+)\]/.exec(raw)?.[1] ?? "";
    const prices = /input \$([0-9.]+) \/ output \$([0-9.]+)/.exec(raw);
    const url = /-- (https:\/\/\S+) --/.exec(raw)?.[1] ?? "";
    const date = /checked (\d{4}-\d{2}-\d{2})/.exec(raw)?.[1] ?? "";
    if (prices) entries.push({ provider, id, roles, input: Number(prices[1]), output: Number(prices[2]), url, date });
  }

  it("lists every catalogue model once, and nothing else", () => {
    expect(entries.map((e) => `${e.provider}/${e.id}`).sort()).toEqual(MODELS.map(key).sort());
  });

  it("matches price, roles, source URL and check date for every model", () => {
    for (const e of entries) {
      const x = m(e.provider, e.id);
      expect(x.standard.inputPerM, e.id).toBe(e.input);
      expect(x.standard.outputPerM, e.id).toBe(e.output);
      expect([...x.roles].join(" and "), e.id).toBe(e.roles);
      expect(x.sourceUrl, e.id).toBe(e.url);
      expect(x.checked, e.id).toBe(e.date);
    }
  });
});
