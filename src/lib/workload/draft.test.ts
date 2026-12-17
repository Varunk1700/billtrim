import { describe, expect, it } from "vitest";
import { MODELS } from "../pricing/catalog";
import { createDraftStore, DRAFT_STORAGE_KEY } from "./draft-store";
import {
  FORM_PROVIDERS,
  MAX_LINES,
  addLine,
  defaultModelId,
  draftFromWorkload,
  duplicateLine,
  emptyDraft,
  modelGroups,
  parseDraft,
  removeLine,
  serializeDraft,
  toWorkload,
  updateLine,
  type Draft,
} from "./draft";
import { PROVIDERS } from "./schema";

/** A Map-backed stand-in for localStorage; `full` makes writes throw like a full quota. */
function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  const s = {
    full: false,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (s.full) throw new Error("QuotaExceededError");
      map.set(k, v);
    },
    removeItem: (k: string) => void map.delete(k),
    map,
  };
  return s;
}

describe("workload form: model picker", () => {
  it("offers all six providers, each with flagship, mid and small models to pick", () => {
    expect([...FORM_PROVIDERS]).toEqual([...PROVIDERS]);
    for (const p of PROVIDERS) {
      const roles = new Set(modelGroups(p).flatMap((g) => g.roles));
      expect([...roles].sort(), p).toEqual(["flagship", "mid", "small"]);
    }
  });

  it("names a two-role model's group after both roles (DeepSeek Flash: mid and small)", () => {
    expect(modelGroups("deepseek").map((g) => g.label)).toEqual(["Flagship", "Mid / small"]);
    expect(modelGroups("anthropic").map((g) => g.label)).toEqual(["Flagship", "Mid", "Small", "Legacy"]);
  });

  it("lists every catalogue model exactly once", () => {
    const listed = PROVIDERS.flatMap((p) => modelGroups(p).flatMap((g) => g.models.map((m) => `${m.provider}/${m.id}`)));
    expect(listed.sort()).toEqual(MODELS.map((m) => `${m.provider}/${m.id}`).sort());
  });

  it("starts a provider on a rated flagship model", () => {
    for (const p of PROVIDERS) {
      const m = MODELS.find((x) => x.provider === p && x.id === defaultModelId(p))!;
      expect(m.roles, p).toContain("flagship");
      expect(m.qualityTier, p).not.toBeNull();
    }
  });
});

describe("workload form: editing lines", () => {
  it("adds lines up to 20, with unique ids, on the last line's provider", () => {
    let d = updateLine(emptyDraft(), "line-1", { provider: "anthropic" });
    for (let i = 0; i < 30; i++) d = addLine(d);
    expect(d.lines).toHaveLength(MAX_LINES);
    expect(new Set(d.lines.map((l) => l.id)).size).toBe(MAX_LINES);
    expect(d.lines.at(-1)!.provider).toBe("anthropic");
  });

  it("never removes the last line, and removes the chosen one otherwise", () => {
    const one = emptyDraft();
    expect(removeLine(one, "line-1")).toBe(one);
    const two = addLine(one);
    expect(removeLine(two, "line-1").lines.map((l) => l.id)).toEqual(["line-2"]);
  });

  it("duplicates a line right after itself with a new id", () => {
    const d = duplicateLine(updateLine(addLine(emptyDraft()), "line-1", { label: "Support bot", requests: "5000" }), "line-1");
    expect(d.lines.map((l) => l.id)).toEqual(["line-1", "line-3", "line-2"]);
    expect(d.lines[1]).toMatchObject({ label: "Support bot (copy)", requests: "5000" });
  });

  it("resets the model when the provider changes, so a line never pairs a model with the wrong provider", () => {
    const d = updateLine(emptyDraft(), "line-1", { provider: "mistral" });
    expect(d.lines[0].modelId).toBe(defaultModelId("mistral"));
    expect(toWorkload(d).ok).toBe(true);
  });
});

describe("workload form: validation", () => {
  it("turns the form into a valid workload, with percentages stored as 0..1 shares", () => {
    const d = updateLine(emptyDraft(), "line-1", { requests: "1,200,000", prefixPct: "60", batchPct: "25", label: "  FAQ bot " });
    const r = toWorkload(d);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.workload.lines[0]).toMatchObject({ requestsPerMonth: 1_200_000, cachedPrefixShare: 0.6, batchableShare: 0.25, label: "FAQ bot" });
  });

  it("explains each bad field in plain words, per line", () => {
    let d = addLine(emptyDraft());
    d = updateLine(d, "line-1", { requests: "", inputTokens: "abc", prefixPct: "150" });
    d = updateLine(d, "line-2", { outputTokens: "-5", batchPct: "2.5.1", modelId: "gpt-imaginary" });
    const r = toWorkload(d);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors["line-1"]).toEqual({
      requests: "Enter a whole number of requests per month (0 to 10 billion).",
      inputTokens: "Enter a whole number of input tokens per request (0 to 2 million).",
      prefixPct: "Enter a percentage from 0 to 100.",
    });
    expect(Object.keys(r.errors["line-2"]).sort()).toEqual(["batchPct", "modelId", "outputTokens"]);
  });

  it("rejects fractional request counts and token counts over 2 million", () => {
    const r = toWorkload(updateLine(emptyDraft(), "line-1", { requests: "10.5", inputTokens: "2000001" }));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(Object.keys(r.errors["line-1"]).sort()).toEqual(["inputTokens", "requests"]);
  });
});

describe("workload form: saved across reloads", () => {
  it("round-trips a draft, including half-typed values", () => {
    const d = updateLine(addLine(emptyDraft()), "line-2", { requests: "12", inputTokens: "", label: "Draft" });
    expect(parseDraft(serializeDraft(d))).toEqual(d);
  });

  it("starts fresh on corrupt, old-format or tampered data instead of crashing", () => {
    const good = JSON.parse(serializeDraft(emptyDraft())) as Draft;
    for (const raw of [
      null,
      "",
      "{not json",
      "[]",
      JSON.stringify({ ...good, version: 0 }),
      JSON.stringify({ ...good, lines: [] }),
      JSON.stringify({ ...good, lines: [{ ...good.lines[0], provider: "groq" }] }),
      JSON.stringify({ ...good, lines: Array.from({ length: 21 }, (_, i) => ({ ...good.lines[0], id: `l${i}` })) }),
    ]) {
      expect(parseDraft(raw), String(raw)).toBeNull();
    }
  });

  it("renames duplicate line ids from storage so lines stay distinct", () => {
    const line = emptyDraft().lines[0];
    const d = parseDraft(JSON.stringify({ version: 1, lines: [line, line] }))!;
    expect(new Set(d.lines.map((l) => l.id)).size).toBe(2);
  });

  it("saves to storage, reads it back in a new store (a reload), and resets", () => {
    const storage = fakeStorage();
    const store = createDraftStore(storage);
    const d = updateLine(emptyDraft(), "line-1", { requests: "777" });
    store.set(d);
    expect(storage.map.get(DRAFT_STORAGE_KEY)).toBe(serializeDraft(d));
    const afterReload = createDraftStore(storage);
    expect(afterReload.getSnapshot()).toEqual(d);
    afterReload.reset();
    expect(createDraftStore(storage).getSnapshot()).toEqual(emptyDraft());
  });

  it("returns the same snapshot object until the draft changes, and notifies subscribers", () => {
    const store = createDraftStore(fakeStorage());
    const a = store.getSnapshot();
    expect(store.getSnapshot()).toBe(a);
    let calls = 0;
    const off = store.subscribe(() => calls++);
    store.set(addLine(a));
    expect(calls).toBe(1);
    expect(store.getSnapshot()).not.toBe(a);
    off();
    store.set(a);
    expect(calls).toBe(1);
  });

  it("keeps working for the visit when storage is full or missing", () => {
    const storage = fakeStorage();
    storage.full = true;
    const store = createDraftStore(storage);
    const d = updateLine(emptyDraft(), "line-1", { requests: "42" });
    store.set(d);
    expect(store.getSnapshot()).toEqual(d);
    const noStorage = createDraftStore(null);
    noStorage.set(d);
    expect(noStorage.getSnapshot()).toEqual(d);
    expect(noStorage.getServerSnapshot()).toEqual(emptyDraft());
  });
});

describe("draftFromWorkload", () => {
  it("turns a workload back into form text that validates to the same workload", async () => {
    const { EXAMPLE } = await import("../report/example");
    const draft = draftFromWorkload(EXAMPLE);
    expect(draft.lines.map((l) => l.prefixPct)).toEqual(["70", "50", "0", "60"]);
    const back = toWorkload(draft);
    expect(back.ok).toBe(true);
    if (back.ok) expect(back.workload.lines.map((l) => ({ ...l, id: "" }))).toEqual(EXAMPLE.lines.map((l) => ({ ...l, id: "" })));
  });
});
