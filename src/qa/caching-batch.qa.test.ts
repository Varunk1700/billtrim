import { describe, expect, it } from "vitest";
import { estimateLine } from "@/lib/engine/cost";
import { MODELS } from "@/lib/pricing/catalog";
import { expectMoney, priced, qaLine, saving, usd } from "./helpers";

// Cache model from ARCHITECTURE.md: with steady traffic the prefix is written once per
// cache lifetime (5 minutes, 30 for OpenAI), so a month has at most 43,200 / 5 = 8,640
// writes (1,440 for OpenAI). Every other request reads the prefix at the cached price.
// Writes cost the documented write price, or the input price where none is listed.

const run = (o: Parameters<typeof qaLine>[0]) => priced(estimateLine(qaLine(o)));

describe("QA: prompt caching", () => {
  it("Haiku 5.5, 75% repeated prefix: writes, reads and fresh input priced separately", () => {
    // 50k requests, 4,000 input (3,000 prefix + 1,000 fresh), 200 output.
    // Current: 50k x (4,000 x 0.10 + 200 x 0.50) / 1M = $25.
    // Cached: fresh $5 + output $5 + 8,640 writes x 3,000 x $0.125 = $3.24 + 41,360 reads x 3,000 x $0.01 = $1.2408.
    const r = run({ requestsPerMonth: 50_000, avgInputTokens: 4_000, avgOutputTokens: 200, cachedPrefixShare: 0.75 });
    expectMoney(r.currentMonthly, 25);
    expectMoney(saving(r, "caching"), 25 - (5 + 5 + 3.24 + 1.2408));
    expectMoney(r.optimisedMonthly, (5 + 5 + 3.24 + 1.2408) * 0.8);
  });

  it("saves nothing when there is no repeated prefix", () => {
    for (const model of MODELS) {
      const r = run({ provider: model.provider, modelId: model.id, quality: "frontier", cachedPrefixShare: 0 });
      expect(saving(r, "caching"), model.id).toBe(0);
    }
  });

  it("handles a 100% repeated prefix", () => {
    // Haiku, 100k x 1,000 input, no output. Current $10. Cached: 8,640 x 1,000 x $0.125 = $1.08 + 91,360 x 1,000 x $0.01 = $0.9136.
    const r = run({ avgInputTokens: 1_000, avgOutputTokens: 0, cachedPrefixShare: 1 });
    expectMoney(saving(r, "caching"), 10 - (1.08 + 0.9136));
  });

  it("caps Anthropic cache writes at one per 5 minutes (8,640 a month)", () => {
    // Sonnet 5.5, frontier (stays), 200k requests, 1,000-token prefix of 2,000.
    // Fresh 200k x 1,000 x $2 = $400, output 200k x 500 x $10 = $1,000,
    // writes 8,640 x 1,000 x $2.50 = $21.60, reads 191,360 x 1,000 x $0.10 = $19.136.
    const r = run({ modelId: "claude-sonnet-5-5", quality: "frontier", requestsPerMonth: 200_000, cachedPrefixShare: 0.5 });
    expectMoney(saving(r, "caching"), 1_800 - (400 + 1_000 + 21.6 + 19.136));
  });

  it("skips caching at low traffic, where every request would pay the write premium", () => {
    for (const requestsPerMonth of [1, 1_000, 8_640]) {
      const r = run({ modelId: "claude-sonnet-5-5", quality: "frontier", requestsPerMonth, cachedPrefixShare: 0.5 });
      const caching = r.levers.find((l) => l.lever === "caching")!;
      expect(caching, String(requestsPerMonth)).toEqual({ lever: "caching", saving: 0, applied: false });
    }
  });

  it("includes automatic caching in OpenAI's current cost, with 30-minute writes (1,440 a month)", () => {
    // GPT-6 Luna: fresh 100k x 1,000 x $0.10 = $10, output 100k x 500 x $0.50 = $25,
    // writes 1,440 x 1,000 x $0.125 = $0.18, reads 98,560 x 1,000 x $0.01 = $0.9856.
    const r = run({ provider: "openai", modelId: "gpt-6-luna", cachedPrefixShare: 0.5 });
    expectMoney(r.currentMonthly, 10 + 25 + 0.18 + 0.9856);
    expect(saving(r, "caching")).toBe(0);
  });

  it("includes automatic caching in Google's and DeepSeek's current cost, with writes at the input price", () => {
    // Gemini 3.5 Flash-Lite: $30 fresh + $125 output + 8,640 x 1,000 x $0.30 + 91,360 x 1,000 x $0.03.
    const lite = run({ provider: "google", modelId: "gemini-3.5-flash-lite", quality: "cheapest", cachedPrefixShare: 0.5 });
    expectMoney(lite.currentMonthly, 30 + 125 + 2.592 + 2.7408);
    expect(saving(lite, "caching")).toBe(0);
    // DeepSeek Flash: $30 fresh + $60 output + 8,640 x 1,000 x $0.30 + 91,360 x 1,000 x $0.006.
    const flash = run({ provider: "deepseek", modelId: "deepseek-flash", cachedPrefixShare: 0.5 });
    expectMoney(flash.currentMonthly, 30 + 60 + 2.592 + 0.54816);
    expect(saving(flash, "caching")).toBe(0);
  });

  it("saves nothing on models with no cache price", () => {
    const qwen = run({ provider: "together", modelId: "Qwen/Qwen3.5-9B", quality: "cheapest", cachedPrefixShare: 0.9 });
    expectMoney(qwen.currentMonthly, usd(100_000, 2_000, 0.17, 500, 0.25));
    expect(saving(qwen, "caching")).toBe(0);
    const ministral = run({ provider: "mistral", modelId: "ministral-3-8b", quality: "cheapest", cachedPrefixShare: 0.9 });
    expect(saving(ministral, "caching")).toBe(0);
  });

  it("prices Mistral Large 4 cache writes at the input price, since Mistral lists no write price", () => {
    // Current $245. Cached: fresh $70 + output $105 + 8,640 x 1,000 x $0.70 = $6.048 + 91,360 x 1,000 x $0.07 = $6.3952.
    const r = run({ provider: "mistral", modelId: "mistral-large-4", cachedPrefixShare: 0.5 });
    const cached = 70 + 105 + 6.048 + 6.3952;
    expectMoney(saving(r, "caching"), 245 - cached);
    expectMoney(r.optimisedMonthly, cached * 0.8);
  });
});

describe("QA: batch", () => {
  it("halves the batchable share on Anthropic", () => {
    // Haiku: 60k standard x $450/1M-tokens-per-request mix = $27, 40k batch at half = $9. Current $45.
    expectMoney(saving(run({ batchableShare: 0.4 }), "batch"), 45 - (27 + 9));
    expectMoney(saving(run({ batchableShare: 1 }), "batch"), 22.5);
    expect(saving(run({ batchableShare: 0 }), "batch")).toBe(0);
  });

  it("never applies a Batch discount where there is no Batch API (DeepSeek, Together)", () => {
    // DeepSeek Flash: 100k x (2,000 x $0.30 + 500 x $1.20) = $120; only the 20% committed discount applies.
    const flash = run({ provider: "deepseek", modelId: "deepseek-flash", batchableShare: 1 });
    expect(saving(flash, "batch")).toBe(0);
    expectMoney(flash.optimisedMonthly, 120 * 0.8);
    expect(saving(run({ provider: "together", modelId: "Qwen/Qwen3.5-9B", quality: "cheapest", batchableShare: 1 }), "batch")).toBe(0);
  });

  it("drops the cache discount in Batch where the Batch table lists no cached price (GPT-4o mini)", () => {
    // Current (automatic caching, no write price, 1,440 writes): $15 fresh + $30 output
    // + 1,440 x 1,000 x $0.15 = $0.216 + 98,560 x 1,000 x $0.075 = $7.392 = $52.608.
    // All in Batch at $0.075 / $0.30 with no cache price: 100k x (2,000 x 0.075 + 500 x 0.30) = $30.
    const r = run({ provider: "openai", modelId: "gpt-4o-mini", cachedPrefixShare: 0.5, batchableShare: 1 });
    expectMoney(r.currentMonthly, 52.608);
    expectMoney(saving(r, "batch"), 52.608 - 30);
  });

  it("stacks caching and Batch on Anthropic, with up to 8,640 cache writes a month in each stream", () => {
    // Corrected after Phase 2. The first version of this test read ARCHITECTURE.md's "at most
    // 8,640 writes a month" as one budget shared by the standard and Batch streams. The doc
    // didn't say, and Batch jobs run hours away from live traffic, so they can't count on
    // its cache. The doc now says each stream keeps its own cache (the cautious reading).
    // Haiku, 100k requests, 1,000-token prefix of 2,000, 500 output, half batchable.
    // After caching: $36.9936.
    // Standard half (50k): 8,640 writes x 1,000 x $0.125 = $1.08 + 41,360 reads x 1,000 x $0.01 = $0.4136 + fresh $5 + output $12.50 = $18.9936.
    // Batch half (50k): 8,640 writes x 1,000 x $0.0625 = $0.54 + 41,360 reads x 1,000 x $0.005 = $0.2068 + fresh $2.50 + output $6.25 = $9.4968.
    const r = run({ cachedPrefixShare: 0.5, batchableShare: 0.5 });
    expectMoney(saving(r, "caching"), 45 - 36.9936);
    expectMoney(saving(r, "batch"), 36.9936 - (18.9936 + 9.4968));
  });
});
