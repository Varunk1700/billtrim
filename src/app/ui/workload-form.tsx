"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { estimateWorkload } from "@/lib/engine/cost";
import { getModel } from "@/lib/pricing/catalog";
import {
  FORM_PROVIDERS,
  MAX_LINES,
  PROVIDER_LABEL,
  addLine,
  duplicateLine,
  modelGroups,
  removeLine,
  toWorkload,
  updateLine,
  type DraftField,
  type DraftLine,
  type LineErrors,
} from "@/lib/workload/draft";
import { draftStore } from "@/lib/workload/draft-store";
import type { QualityRequirement, TaskType } from "@/lib/workload/schema";

const TASK_LABEL: Record<TaskType, string> = {
  chat: "Chat",
  classification: "Classification / extraction",
  summarisation: "Summarisation",
  code: "Code generation",
  rag: "RAG / Q&A",
  agentic: "Agentic / multi-step",
};

const QUALITY_LABEL: Record<QualityRequirement, string> = {
  frontier: "Must stay frontier",
  good_enough: "Good enough",
  cheapest: "Cheapest that works",
};

const usd = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n < 100 ? 2 : 0 });

const inputClass =
  "w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 aria-[invalid=true]:border-red-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";
const buttonClass =
  "rounded-md px-3 py-2 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 disabled:cursor-not-allowed disabled:opacity-50";

export default function WorkloadForm() {
  const store = draftStore();
  const draft = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
  // Errors show after a field is left (blur) or after "Check my workload", not while typing.
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [showAll, setShowAll] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const checked = useMemo(() => toWorkload(draft), [draft]);
  const errors: Record<string, LineErrors> = checked.ok ? {} : checked.errors;
  const estimate = useMemo(() => (checked.ok ? estimateWorkload(checked.workload) : null), [checked]);

  const errorFor = (lineId: string, field: DraftField) =>
    showAll || touched.has(`${lineId}.${field}`) ? errors[lineId]?.[field] : undefined;
  const anyErrorShown = Object.entries(errors).some(([lineId, e]) => Object.keys(e).some((f) => errorFor(lineId, f as DraftField)));
  const touch = (lineId: string, field: DraftField) =>
    setTouched((t) => (t.has(`${lineId}.${field}`) ? t : new Set(t).add(`${lineId}.${field}`)));
  const change = (lineId: string, patch: Partial<Omit<DraftLine, "id">>) => store.set(updateLine(draft, lineId, patch));

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setShowAll(true);
      }}
      className="flex flex-col gap-6"
      aria-label="Your LLM workload"
    >
      <ol className="flex flex-col gap-4">
        {draft.lines.map((line, index) => (
          <li key={line.id}>
            <LineCard
              line={line}
              index={index}
              canRemove={draft.lines.length > 1}
              canDuplicate={draft.lines.length < MAX_LINES}
              errorFor={(field) => errorFor(line.id, field)}
              onBlur={(field) => touch(line.id, field)}
              onChange={(patch) => change(line.id, patch)}
              onDuplicate={() => store.set(duplicateLine(draft, line.id))}
              onRemove={() => store.set(removeLine(draft, line.id))}
            />
          </li>
        ))}
      </ol>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={`${buttonClass} border border-zinc-300 bg-white text-zinc-900 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100`}
          disabled={draft.lines.length >= MAX_LINES}
          onClick={() => store.set(addLine(draft))}
        >
          Add a line
        </button>
        <span className="text-sm text-zinc-600 dark:text-zinc-400">
          {draft.lines.length} of {MAX_LINES} lines. Saved in this browser as you type.
        </span>
        <span className="ml-auto flex items-center gap-2">
          {confirmReset ? (
            <>
              <span className="text-sm text-zinc-700 dark:text-zinc-300">Clear all {draft.lines.length} lines?</span>
              <button
                type="button"
                className={`${buttonClass} bg-red-700 text-white hover:bg-red-800`}
                onClick={() => {
                  store.reset();
                  setTouched(new Set());
                  setShowAll(false);
                  setConfirmReset(false);
                }}
              >
                Clear lines
              </button>
              <button type="button" className={`${buttonClass} text-zinc-700 hover:underline dark:text-zinc-300`} onClick={() => setConfirmReset(false)}>
                Keep them
              </button>
            </>
          ) : (
            <button type="button" className={`${buttonClass} text-zinc-700 hover:underline dark:text-zinc-300`} onClick={() => setConfirmReset(true)}>
              Start over
            </button>
          )}
        </span>
      </div>

      <section aria-live="polite" className="rounded-lg border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-900">
        {estimate ? (
          <div className="flex flex-col gap-2">
            <h2 className="text-base font-semibold">Quick estimate</h2>
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Stat label="You spend now" value={`${usd(estimate.currentMonthly)}/mo`} />
              <Stat label="Could spend" value={`${usd(estimate.optimisedMonthly)}/mo`} />
              <Stat label="Saving" value={`${usd(estimate.annualSaving)}/yr`} />
            </dl>
            {estimate.unverified.monthly > 0 && (
              <p className="text-sm text-zinc-600 dark:text-zinc-400">
                Plus up to {usd(estimate.unverified.monthly)}/mo from routing simple requests to smaller models. Not counted above:
                no benchmark backs it yet.
              </p>
            )}
            <p className="text-sm text-zinc-600 dark:text-zinc-400">The full breakdown, with a reason for every line, is coming next.</p>
          </div>
        ) : (
          <div className="flex flex-col items-start gap-2">
            <p className="text-sm text-zinc-700 dark:text-zinc-300">
              {anyErrorShown ? "Fix the highlighted fields to see your estimate." : "Fill in your workload to see an estimate."}
            </p>
            {!anyErrorShown && (
              <button type="submit" className={`${buttonClass} bg-emerald-700 text-white hover:bg-emerald-800`}>
                Check my workload
              </button>
            )}
          </div>
        )}
      </section>
    </form>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-zinc-500">{label}</dt>
      <dd className="text-xl font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

interface LineCardProps {
  line: DraftLine;
  index: number;
  canRemove: boolean;
  canDuplicate: boolean;
  errorFor: (field: DraftField) => string | undefined;
  onBlur: (field: DraftField) => void;
  onChange: (patch: Partial<Omit<DraftLine, "id">>) => void;
  onDuplicate: () => void;
  onRemove: () => void;
}

function LineCard({ line, index, canRemove, canDuplicate, errorFor, onBlur, onChange, onDuplicate, onRemove }: LineCardProps) {
  const id = (field: string) => `${line.id}-${field}`;
  const model = getModel(line.provider, line.modelId);
  const name = line.label.trim() || `Line ${index + 1}`;

  const field = (key: DraftField, label: string, control: (props: FieldProps) => React.ReactNode, hint?: string) => {
    const error = errorFor(key);
    const describedBy = [hint ? id(`${key}-hint`) : null, error ? id(`${key}-error`) : null].filter(Boolean).join(" ") || undefined;
    return (
      <div className="flex flex-col gap-1">
        <label htmlFor={id(key)} className="text-sm font-medium text-zinc-800 dark:text-zinc-200">
          {label}
        </label>
        {control({ id: id(key), "aria-invalid": error ? true : undefined, "aria-describedby": describedBy, onBlur: () => onBlur(key) })}
        {hint && (
          <p id={id(`${key}-hint`)} className="text-xs text-zinc-500">
            {hint}
          </p>
        )}
        {error && (
          <p id={id(`${key}-error`)} className="text-xs text-red-700 dark:text-red-400">
            {error}
          </p>
        )}
      </div>
    );
  };

  const text = (key: "requests" | "inputTokens" | "outputTokens" | "prefixPct" | "batchPct", decimal = false) =>
    function NumberInput(p: FieldProps) {
      return (
    <input
      {...p}
      type="text"
      inputMode={decimal ? "decimal" : "numeric"}
      autoComplete="off"
      className={inputClass}
      value={line[key]}
      onChange={(e) => onChange({ [key]: e.target.value })}
    />
      );
    };

  return (
    <fieldset className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <legend className="px-1 text-sm font-semibold">{name}</legend>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="min-w-48 flex-1">
          {field("label", "Name (optional)", (p) => (
            <input {...p} type="text" maxLength={80} placeholder="e.g. Support chatbot" className={inputClass} value={line.label} onChange={(e) => onChange({ label: e.target.value })} />
          ))}
        </div>
        <div className="flex gap-2">
          <button type="button" className={`${buttonClass} text-zinc-700 hover:underline dark:text-zinc-300`} disabled={!canDuplicate} onClick={onDuplicate}>
            Duplicate<span className="sr-only"> {name}</span>
          </button>
          <button type="button" className={`${buttonClass} text-red-700 hover:underline dark:text-red-400`} disabled={!canRemove} onClick={onRemove}>
            Remove<span className="sr-only"> {name}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {field("provider", "Provider", (p) => (
          <select {...p} className={inputClass} value={line.provider} onChange={(e) => onChange({ provider: e.target.value as DraftLine["provider"] })}>
            {FORM_PROVIDERS.map((prov) => (
              <option key={prov} value={prov}>
                {PROVIDER_LABEL[prov]}
              </option>
            ))}
          </select>
        ))}
        {field(
          "modelId",
          "Model",
          (p) => (
            <select {...p} className={inputClass} value={line.modelId} onChange={(e) => onChange({ modelId: e.target.value })}>
              {!model && <option value={line.modelId}>Pick a model</option>}
              {modelGroups(line.provider).map((g) => (
                <optgroup key={g.label} label={g.label}>
                  {g.models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          ),
          model ? `$${model.standard.inputPerM} in / $${model.standard.outputPerM} out per 1M tokens` : undefined,
        )}
        {field("requests", "Requests per month", text("requests"))}
        {field("inputTokens", "Input tokens per request", text("inputTokens"), "Average prompt size, including system prompt.")}
        {field("outputTokens", "Output tokens per request", text("outputTokens"), "Average length of the reply.")}
        {field("taskType", "Task type", (p) => (
          <select {...p} className={inputClass} value={line.taskType} onChange={(e) => onChange({ taskType: e.target.value as TaskType })}>
            {Object.entries(TASK_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        ))}
        {field("quality", "Quality needed", (p) => (
          <select {...p} className={inputClass} value={line.quality} onChange={(e) => onChange({ quality: e.target.value as QualityRequirement })}>
            {Object.entries(QUALITY_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        ))}
        {field("prefixPct", "Repeated prompt prefix (%)", text("prefixPct", true), "Share of each prompt that is identical every time, such as instructions.")}
        {field("batchPct", "Can wait 24 hours (%)", text("batchPct", true), "Share of requests that don't need an instant answer.")}
      </div>
    </fieldset>
  );
}

interface FieldProps {
  id: string;
  "aria-invalid"?: true;
  "aria-describedby"?: string;
  onBlur: () => void;
}
