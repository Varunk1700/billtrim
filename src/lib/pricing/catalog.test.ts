import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PROVIDERS, type Provider } from "../workload/schema";
import { TASK_SCORES, type Benchmark } from "./benchmarks";
import {
  MODELS,
  ROLE_ORDER,
  getModel,
  modelsInRole,
  ratesFor,
  roleOf,
  tierFromAaIndex,
  type Role,
  type TokenRates,
} from "./catalog";

const readDoc = (name: string) => readFileSync(new URL(`../../../${name}`, import.meta.url), "utf8");

const TABLE_PROVIDERS: Record<string, Provider> = {
  OpenAI: "openai",
  Anthropic: "anthropic",
  Google: "google",
  Mistral: "mistral",
  DeepSeek: "deepseek",
  Together: "together",
};

/** The table rows (as trimmed cells) under one "## heading" of a document, data rows only. */
function tableRows(doc: string, heading: string): string[][] {
  const lines = readDoc(doc).split(/\r?\n/);
  const start = lines.indexOf(`## ${heading}`);
  expect(start, `${doc} has no "## ${heading}" section`).toBeGreaterThanOrEqual(0);
  const end = lines.findIndex((l, i) => i > start && l.startsWith("## "));
  return lines
    .slice(start + 1, end === -1 ? undefined : end)
    .map((row) => row.split("|").map((cell) => cell.trim()))
    .filter((cells) => cells[1] in TABLE_PROVIDERS);
}

function parseRoles(text: string | undefined): Role[] {
  if (!text || text === "-") return [];
  return text.split(" and ") as Role[];
}

describe("model catalog", () => {
  it("has no duplicate model ids within a provider", () => {
    const keys = MODELS.map((m) => `${m.provider}/${m.id}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("gives every model a role, and every provider a tiered model in each role", () => {
    for (const m of MODELS) expect(m.roles.length, `${m.id} has no role`).toBeGreaterThan(0);
    for (const provider of PROVIDERS) {
      for (const role of ROLE_ORDER) {
        const tiered = modelsInRole(provider, role).filter((m) => m.qualityTier !== null);
        expect(tiered.length, `${provider} has no tiered ${role} model`).toBeGreaterThan(0);
      }
    }
    // DeepSeek Flash holds two roles; its own role for downgrading is the smaller one.
    expect(roleOf(getModel("deepseek", "deepseek-flash")!)).toBe("small");
  });

  it("represents the three Together models as flagship, mid and small", () => {
    const ids = ROLE_ORDER.map((role) => modelsInRole("together", role).map((m) => m.id));
    expect(ids).toEqual([["moonshotai/Kimi-K3.1-Pro"], ["zai-org/GLM-5.3"], ["Qwen/Qwen3.5-9B"]]);
  });

  it("has sane prices: cache reads cheaper than input, batch never dearer than standard", () => {
    const check = (label: string, r: TokenRates) => {
      expect(r.inputPerM, label).toBeGreaterThan(0);
      expect(r.outputPerM, label).toBeGreaterThan(0);
      if (r.cachedInputPerM !== null) expect(r.cachedInputPerM, label).toBeLessThan(r.inputPerM);
      if (r.cacheWritePerM !== null) expect(r.cacheWritePerM, label).toBeGreaterThanOrEqual(r.inputPerM);
    };
    for (const m of MODELS) {
      check(m.id, m.standard);
      if (m.batch) {
        check(`${m.id} batch`, m.batch);
        expect(m.batch.inputPerM).toBeLessThanOrEqual(m.standard.inputPerM);
        expect(m.batch.outputPerM).toBeLessThanOrEqual(m.standard.outputPerM);
      }
      if (m.longContext) {
        check(`${m.id} long`, m.longContext.standard);
        expect(m.longContext.standard.inputPerM).toBeGreaterThan(m.standard.inputPerM);
      }
      expect(m.sourceUrl).toMatch(/^https:\/\//);
      expect(m.checked).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("puts every scored model in the tier its benchmark score implies", () => {
    for (const m of MODELS) {
      if (m.aaIndex !== null) expect(m.qualityTier, m.id).toBe(tierFromAaIndex(m.aaIndex));
    }
  });

  it("switches to long-context and batch rates when they apply", () => {
    const haiku = getModel("anthropic", "claude-haiku-5-5")!;
    expect(ratesFor(haiku, 50_000)?.inputPerM).toBe(0.1);
    expect(ratesFor(haiku, 150_000)?.inputPerM).toBe(0.5);
    expect(ratesFor(haiku, 150_000, "batch")?.inputPerM).toBe(0.25);
    // DeepSeek has no batch API, so there is no batch rate to apply.
    expect(ratesFor(getModel("deepseek", "deepseek-flash")!, 1_000, "batch")).toBeNull();
    expect(getModel("openai", "no-such-model")).toBeUndefined();
  });
});

describe("catalog matches the documentation", () => {
  it("matches every price line and role in PRICING_SOURCES.md, in both directions", () => {
    const sections: Record<string, Provider> = {
      OpenAI: "openai",
      Anthropic: "anthropic",
      "Google (Gemini)": "google",
      Mistral: "mistral",
      DeepSeek: "deepseek",
      "Together AI (hosted open-weight)": "together",
    };
    const line = /^- (\S+)(?: \[([^\]]+)\])?(?: \([^)]*\))?: input \$([\d.]+) \/ output \$([\d.]+) per 1M tokens/;
    const documented = new Set<string>();
    let provider: Provider | undefined;

    for (const text of readDoc("PRICING_SOURCES.md").split(/\r?\n/)) {
      if (text.startsWith("## ")) provider = sections[text.slice(3)];
      const match = line.exec(text);
      if (!match || !provider) continue;
      const [, id, roles, input, output] = match;
      const model = getModel(provider, id);
      expect(model, `${provider}/${id} is documented but missing from the catalog`).toBeDefined();
      expect(model!.standard.inputPerM, `${id} input`).toBe(Number(input));
      expect(model!.standard.outputPerM, `${id} output`).toBe(Number(output));
      expect([...model!.roles], `${id} roles`).toEqual(parseRoles(roles));
      documented.add(`${provider}/${id}`);
    }

    for (const m of MODELS) {
      expect(documented.has(`${m.provider}/${m.id}`), `${m.id} has no line in PRICING_SOURCES.md`).toBe(true);
    }
  });

  it("matches every row of the tier table in MODEL_TIERS.md, in both directions", () => {
    const documented = new Set<string>();

    for (const [, providerName, modelCell, role, index, tier] of tableRows("MODEL_TIERS.md", "All tiered models")) {
      const provider = TABLE_PROVIDERS[providerName];
      const id = modelCell.split(" ")[0];
      const model = getModel(provider, id);
      expect(model, `${provider}/${id} is in MODEL_TIERS.md but missing from the catalog`).toBeDefined();
      expect([...model!.roles], `${id} roles`).toEqual(parseRoles(role));
      expect(model!.qualityTier, `${id} tier`).toBe(tier);
      expect(model!.aaIndex, `${id} AA index`).toBe(index === "not scored" ? null : parseInt(index, 10));
      documented.add(`${provider}/${id}`);
    }

    for (const m of MODELS.filter((m) => m.qualityTier !== null)) {
      expect(documented.has(`${m.provider}/${m.id}`), `${m.id} is tiered but not in MODEL_TIERS.md`).toBe(true);
    }
  });

  it("matches every row of the task evidence table in MODEL_TIERS.md, in both directions", () => {
    const columns: Benchmark[] = ["frontiercode", "automationbench", "lcr"];
    const documented = new Set<string>();

    for (const [, providerName, id, setting, ...scores] of tableRows("MODEL_TIERS.md", "Task evidence")) {
      const key = `${TABLE_PROVIDERS[providerName]}/${id}`;
      expect(getModel(TABLE_PROVIDERS[providerName], id), `${key} is not in the catalog`).toBeDefined();
      const entry = TASK_SCORES[key];
      if (setting === "not tested") {
        expect(entry, `${key} has scores in code but none in the doc`).toBeUndefined();
      } else {
        expect(entry?.setting, `${key} setting`).toBe(setting);
        columns.forEach((benchmark, i) => {
          const cell = scores[i];
          expect(entry.scores[benchmark] ?? null, `${key} ${benchmark}`).toBe(cell === "-" ? null : Number(cell));
        });
      }
      documented.add(key);
    }

    for (const m of MODELS.filter((m) => m.qualityTier !== null)) {
      expect(documented.has(`${m.provider}/${m.id}`), `${m.id} is tiered but has no task evidence row`).toBe(true);
    }
    for (const key of Object.keys(TASK_SCORES)) expect(documented.has(key), `${key} is not documented`).toBe(true);
  });
});
