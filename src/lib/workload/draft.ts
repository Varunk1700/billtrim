import { z } from "zod";
import { MODELS, ROLE_ORDER, getModel, modelsFor, type ModelPricing, type Role } from "../pricing/catalog";
import {
  PROVIDERS,
  ProviderSchema,
  QualitySchema,
  TaskTypeSchema,
  WorkloadSchema,
  type Provider,
  type Workload,
  type WorkloadLine,
} from "./schema";

/**
 * The form's working copy of a workload. It keeps what the user typed as text (so a
 * half-typed number survives a reload) and shows shares as percentages, which is how
 * people think about them. `toWorkload` turns it into a validated Workload.
 */

export const MAX_LINES = 20;
export const DRAFT_VERSION = 1;

export interface DraftLine {
  id: string;
  label: string;
  provider: Provider;
  modelId: string;
  requests: string;
  inputTokens: string;
  outputTokens: string;
  taskType: WorkloadLine["taskType"];
  quality: WorkloadLine["quality"];
  /** Repeated prompt prefix, as a percentage of input tokens. */
  prefixPct: string;
  /** Share of requests that can wait 24 hours, as a percentage. */
  batchPct: string;
}

export interface Draft {
  version: typeof DRAFT_VERSION;
  lines: DraftLine[];
}

export const PROVIDER_LABEL: Record<Provider, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  google: "Google Gemini",
  mistral: "Mistral",
  deepseek: "DeepSeek",
  together: "Together AI (open-weight)",
};

/**
 * Models for a provider's picker, grouped by role. A model in two roles (DeepSeek Flash is
 * both mid and small) gets one group named after both. Models with no quality tier go
 * last, as "Legacy".
 */
export function modelGroups(provider: Provider): { label: string; roles: Role[]; models: ModelPricing[] }[] {
  const cap = (r: string) => r[0].toUpperCase() + r.slice(1);
  const groups: { label: string; roles: Role[]; models: ModelPricing[] }[] = [];
  const rated = modelsFor(provider)
    .filter((m) => m.qualityTier !== null)
    .sort((a, b) => ROLE_ORDER.indexOf(a.roles[0]) - ROLE_ORDER.indexOf(b.roles[0]));
  for (const m of rated) {
    const roles = ROLE_ORDER.filter((r) => m.roles.includes(r));
    const label = roles.map((r, i) => (i === 0 ? cap(r) : r)).join(" / ");
    const group = groups.find((g) => g.label === label);
    if (group) group.models.push(m);
    else groups.push({ label, roles, models: [m] });
  }
  const legacy = modelsFor(provider).filter((m) => m.qualityTier === null);
  if (legacy.length > 0) groups.push({ label: "Legacy", roles: [], models: legacy });
  return groups;
}

/** The model a new line or a provider switch starts on: the provider's first rated flagship. */
export function defaultModelId(provider: Provider): string {
  const all = modelsFor(provider);
  return (all.find((m) => m.qualityTier !== null && m.roles.includes("flagship")) ?? all[0]).id;
}

export function newLine(id: string, provider: Provider = "openai"): DraftLine {
  return {
    id,
    label: "",
    provider,
    modelId: defaultModelId(provider),
    requests: "100000",
    inputTokens: "2000",
    outputTokens: "500",
    taskType: "chat",
    quality: "good_enough",
    prefixPct: "0",
    batchPct: "0",
  };
}

export function emptyDraft(): Draft {
  return { version: DRAFT_VERSION, lines: [newLine("line-1")] };
}

/** A line id not used in the draft yet. */
export function nextLineId(draft: Draft): string {
  const used = new Set(draft.lines.map((l) => l.id));
  for (let n = draft.lines.length + 1; ; n++) if (!used.has(`line-${n}`)) return `line-${n}`;
}

export function addLine(draft: Draft): Draft {
  if (draft.lines.length >= MAX_LINES) return draft;
  const last = draft.lines.at(-1);
  return { ...draft, lines: [...draft.lines, newLine(nextLineId(draft), last?.provider)] };
}

export function duplicateLine(draft: Draft, id: string): Draft {
  const i = draft.lines.findIndex((l) => l.id === id);
  if (i < 0 || draft.lines.length >= MAX_LINES) return draft;
  const copy = { ...draft.lines[i], id: nextLineId(draft), label: draft.lines[i].label ? `${draft.lines[i].label} (copy)`.slice(0, 80) : "" };
  return { ...draft, lines: [...draft.lines.slice(0, i + 1), copy, ...draft.lines.slice(i + 1)] };
}

export function removeLine(draft: Draft, id: string): Draft {
  if (draft.lines.length <= 1) return draft;
  return { ...draft, lines: draft.lines.filter((l) => l.id !== id) };
}

export function updateLine(draft: Draft, id: string, patch: Partial<Omit<DraftLine, "id">>): Draft {
  return {
    ...draft,
    lines: draft.lines.map((l) => {
      if (l.id !== id) return l;
      const next = { ...l, ...patch };
      // A model id only makes sense for its own provider.
      if (patch.provider && patch.provider !== l.provider && !patch.modelId) next.modelId = defaultModelId(patch.provider);
      return next;
    }),
  };
}

// ---- Validation ---------------------------------------------------------------------

export type DraftField = keyof Omit<DraftLine, "id">;
export type LineErrors = Partial<Record<DraftField, string>>;
export type ToWorkloadResult = { ok: true; workload: Workload } | { ok: false; errors: Record<string, LineErrors> };

/** Text to number: blank or non-numeric becomes NaN, so the schema reports it. */
const num = (s: string) => (s.trim() === "" ? Number.NaN : Number(s.replace(/[,_\s]/g, "")));
const pct = (s: string) => num(s) / 100;

const FIELD_OF: Partial<Record<keyof WorkloadLine, DraftField>> = {
  label: "label",
  provider: "provider",
  modelId: "modelId",
  requestsPerMonth: "requests",
  avgInputTokens: "inputTokens",
  avgOutputTokens: "outputTokens",
  taskType: "taskType",
  quality: "quality",
  cachedPrefixShare: "prefixPct",
  batchableShare: "batchPct",
};

const MESSAGE: Partial<Record<DraftField, string>> = {
  requests: "Enter a whole number of requests per month (0 to 10 billion).",
  inputTokens: "Enter a whole number of input tokens per request (0 to 2 million).",
  outputTokens: "Enter a whole number of output tokens per request (0 to 2 million).",
  prefixPct: "Enter a percentage from 0 to 100.",
  batchPct: "Enter a percentage from 0 to 100.",
  label: "Keep the name to 80 characters or fewer.",
};

export function toWorkload(draft: Draft): ToWorkloadResult {
  const errors: Record<string, LineErrors> = {};
  for (const l of draft.lines) {
    if (!getModel(l.provider, l.modelId)) (errors[l.id] ??= {}).modelId = "Pick a model from the list.";
  }
  const parsed = WorkloadSchema.safeParse({
    lines: draft.lines.map((l) => ({
      id: l.id,
      label: l.label,
      provider: l.provider,
      modelId: l.modelId,
      requestsPerMonth: num(l.requests),
      avgInputTokens: num(l.inputTokens),
      avgOutputTokens: num(l.outputTokens),
      taskType: l.taskType,
      quality: l.quality,
      cachedPrefixShare: pct(l.prefixPct),
      batchableShare: pct(l.batchPct),
    })),
  });
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const [, index, key] = issue.path;
      const line = typeof index === "number" ? draft.lines[index] : undefined;
      const field = typeof key === "string" ? FIELD_OF[key as keyof WorkloadLine] : undefined;
      if (!line || !field) continue;
      (errors[line.id] ??= {})[field] ??= MESSAGE[field] ?? issue.message;
    }
  }
  if (Object.keys(errors).length > 0 || !parsed.success) return { ok: false, errors };
  return { ok: true, workload: parsed.data };
}

// ---- Saving and loading -------------------------------------------------------------

const DraftLineSchema = z.object({
  id: z.string().min(1).max(40),
  label: z.string().max(200),
  provider: ProviderSchema,
  modelId: z.string().max(200),
  requests: z.string().max(40),
  inputTokens: z.string().max(40),
  outputTokens: z.string().max(40),
  taskType: TaskTypeSchema,
  quality: QualitySchema,
  prefixPct: z.string().max(40),
  batchPct: z.string().max(40),
});
const DraftSchema = z.object({ version: z.literal(DRAFT_VERSION), lines: z.array(DraftLineSchema).min(1).max(MAX_LINES) });

/**
 * Read a saved draft. Anything that isn't a valid draft of this version (corrupt JSON,
 * an old format, edited storage) gives null, and the form starts fresh instead of crashing.
 * Duplicate line ids are renamed so the form can tell lines apart.
 */
export function parseDraft(raw: string | null): Draft | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsed = DraftSchema.safeParse(data);
  if (!parsed.success) return null;
  const draft: Draft = { version: DRAFT_VERSION, lines: [] };
  for (const line of parsed.data.lines) {
    const id = draft.lines.some((l) => l.id === line.id) ? nextLineId(draft) : line.id;
    draft.lines.push({ ...line, id });
  }
  return draft;
}

export function serializeDraft(draft: Draft): string {
  return JSON.stringify(draft);
}

/** True if every provider in the catalogue can be picked in the form. */
export const FORM_PROVIDERS: readonly Provider[] = PROVIDERS.filter((p) => MODELS.some((m) => m.provider === p));

/** A share (0..1) as the form's percentage text, without float noise: 0.7 -> "70". */
const asPct = (share: number) => String(Number((share * 100).toFixed(4)));

/** The form's draft for a validated workload, e.g. to edit a shared report. */
export function draftFromWorkload(workload: Workload): Draft {
  return {
    version: DRAFT_VERSION,
    lines: workload.lines.map((l, i) => ({
      id: `line-${i + 1}`,
      label: l.label,
      provider: l.provider,
      modelId: l.modelId,
      requests: String(l.requestsPerMonth),
      inputTokens: String(l.avgInputTokens),
      outputTokens: String(l.avgOutputTokens),
      taskType: l.taskType,
      quality: l.quality,
      prefixPct: asPct(l.cachedPrefixShare),
      batchPct: asPct(l.batchableShare),
    })),
  };
}
