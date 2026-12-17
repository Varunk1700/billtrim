"use client";

import { useState } from "react";
import { getModel } from "@/lib/pricing/catalog";
import {
  FORM_PROVIDERS,
  MAX_LINES,
  PROVIDER_LABEL,
  addLine,
  duplicateLine,
  modelGroups,
  removeLine,
  updateLine,
  type Draft,
  type DraftField,
  type DraftLine,
  type LineErrors,
} from "@/lib/workload/draft";
import type { DraftStore } from "@/lib/workload/draft-store";
import type { QualityRequirement, TaskType } from "@/lib/workload/schema";
import { usd } from "./format";
import { QUALITY_LABEL, TASK_LABEL } from "./labels";

interface Props {
  store: DraftStore;
  draft: Draft;
  errors: Record<string, LineErrors>;
  /** Current monthly cost per line id, when the whole workload is valid. */
  lineCosts: Record<string, number> | null;
  onTrim: () => void;
  showAll: boolean;
  onReset: () => void;
  /** True while the report is loading after a valid Trim. */
  busy?: boolean;
  /** Fields per line id that the intake model guessed; shown with a "guess" tag until edited. */
  guessed?: Record<string, readonly DraftField[]>;
  /** Called with the fields a change touched, so their guess tags can go. */
  onEdited?: (lineId: string, fields: DraftField[]) => void;
}

export default function WorkloadForm({ store, draft, errors, lineCosts, onTrim, showAll, onReset, busy = false, guessed, onEdited }: Props) {
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [confirmReset, setConfirmReset] = useState(false);

  const errorFor = (lineId: string, field: DraftField) =>
    showAll || touched.has(`${lineId}.${field}`) ? errors[lineId]?.[field] : undefined;
  const touch = (lineId: string, field: DraftField) =>
    setTouched((t) => (t.has(`${lineId}.${field}`) ? t : new Set(t).add(`${lineId}.${field}`)));
  const change = (lineId: string, patch: Partial<Omit<DraftLine, "id">>) => {
    store.set(updateLine(draft, lineId, patch));
    onEdited?.(lineId, Object.keys(patch) as DraftField[]);
  };
  const invalidCount = Object.keys(errors).length;

  return (
    <form
      id="workload-form"
      noValidate
      aria-label="Your LLM workload"
      onSubmit={(e) => {
        e.preventDefault();
        onTrim();
        if (invalidCount > 0) {
          requestAnimationFrame(() => document.querySelector<HTMLElement>('#workload [aria-invalid="true"]')?.focus());
        }
      }}
    >
      <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {draft.lines.map((line, index) => (
          <li key={line.id} className="item">
            <LineItem
              line={line}
              index={index}
              cost={lineCosts?.[line.id]}
              guessed={guessed?.[line.id]}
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

      <div className="formbar">
        <button
          type="button"
          className="btn btn--ghost btn--small"
          disabled={draft.lines.length >= MAX_LINES}
          onClick={() => store.set(addLine(draft))}
        >
          Add a line
        </button>
        <span className="note">
          {draft.lines.length} of {MAX_LINES} lines, saved in this browser as you type.
        </span>
        <span className="spacer" />
        {confirmReset ? (
          <span className="confirm" role="group" aria-label="Confirm clearing the workload">
            <span>Clear all {draft.lines.length} lines?</span>
            <button
              type="button"
              className="btn btn--ghost btn--small"
              onClick={() => {
                store.reset();
                setTouched(new Set());
                setConfirmReset(false);
                onReset();
              }}
            >
              Clear lines
            </button>
            <button type="button" className="textbtn" onClick={() => setConfirmReset(false)}>
              Keep them
            </button>
          </span>
        ) : (
          <button type="button" className="textbtn" onClick={() => setConfirmReset(true)}>
            Start over
          </button>
        )}
        <button type="submit" className="btn btn--primary" disabled={busy} aria-busy={busy || undefined}>
          {busy ? "Scanning your bill…" : "Trim my bill"}{" "}
          <span className="arrow" aria-hidden="true">
            →
          </span>
        </button>
      </div>
      {showAll && invalidCount > 0 && (
        <p role="alert" className="err" style={{ color: "var(--danger)", margin: "14px 0 0", fontSize: 15 }}>
          {invalidCount === 1 ? "One line has" : `${invalidCount} lines have`} a field to fix before we can price it.
        </p>
      )}
    </form>
  );
}

interface LineItemProps {
  line: DraftLine;
  index: number;
  cost: number | undefined;
  guessed?: readonly DraftField[];
  canRemove: boolean;
  canDuplicate: boolean;
  errorFor: (field: DraftField) => string | undefined;
  onBlur: (field: DraftField) => void;
  onChange: (patch: Partial<Omit<DraftLine, "id">>) => void;
  onDuplicate: () => void;
  onRemove: () => void;
}

interface FieldProps {
  id: string;
  "aria-invalid"?: true;
  "aria-describedby"?: string;
  onBlur: () => void;
}

function LineItem({ line, index, cost, guessed, canRemove, canDuplicate, errorFor, onBlur, onChange, onDuplicate, onRemove }: LineItemProps) {
  const id = (field: string) => `${line.id}-${field}`;
  const model = getModel(line.provider, line.modelId);
  const name = line.label.trim() || `Line ${index + 1}`;

  const field = (key: DraftField, label: string, cls: string, control: (p: FieldProps) => React.ReactNode, hint?: string) => {
    const error = errorFor(key);
    const describedBy = [hint ? id(`${key}-hint`) : null, error ? id(`${key}-error`) : null].filter(Boolean).join(" ") || undefined;
    return (
      <div className={`field ${cls}`}>
        <label htmlFor={id(key)}>
          {label}
          {guessed?.includes(key) && <span className="guess">guess</span>}
        </label>
        {control({ id: id(key), "aria-invalid": error ? true : undefined, "aria-describedby": describedBy, onBlur: () => onBlur(key) })}
        {hint && (
          <span id={id(`${key}-hint`)} className="hint">
            {hint}
          </span>
        )}
        {error && (
          <span id={id(`${key}-error`)} className="err">
            {error}
          </span>
        )}
      </div>
    );
  };

  const numberInput = (key: "requests" | "inputTokens" | "outputTokens") =>
    function NumberInput(p: FieldProps) {
      return (
        <input
          {...p}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          className="control control--num"
          value={line[key]}
          onChange={(e) => onChange({ [key]: e.target.value })}
        />
      );
    };

  const percentInput = (key: "prefixPct" | "batchPct") =>
    function PercentInput(p: FieldProps) {
      return (
        <span className="suffix">
          <input
            {...p}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            className="control control--num"
            value={line[key]}
            onChange={(e) => onChange({ [key]: e.target.value })}
          />
          <span aria-hidden="true">%</span>
        </span>
      );
    };

  return (
    <>
      <div className="item__head">
        <span className="item__no" aria-hidden="true">
          {String(index + 1).padStart(2, "0")}
        </span>
        <div className="item__name">
          <label htmlFor={id("label")} className="sr-only">
            Name for line {index + 1} (optional)
          </label>
          <input
            id={id("label")}
            type="text"
            maxLength={80}
            placeholder={`Line ${index + 1}: name it, e.g. Support chat`}
            value={line.label}
            onChange={(e) => onChange({ label: e.target.value })}
            onBlur={() => onBlur("label")}
          />
        </div>
        <span className="item__cost">{cost !== undefined ? `${usd(cost)}/mo` : ""}</span>
        <span className="item__tools">
          <button type="button" className="textbtn" disabled={!canDuplicate} onClick={onDuplicate}>
            Duplicate<span className="sr-only"> {name}</span>
          </button>
          <button type="button" className="textbtn" disabled={!canRemove} onClick={onRemove}>
            Remove<span className="sr-only"> {name}</span>
          </button>
        </span>
      </div>

      <div className="fields">
        {field("provider", "Provider", "f-provider", (p) => (
          <select
            {...p}
            className="control"
            value={line.provider}
            onChange={(e) => onChange({ provider: e.target.value as DraftLine["provider"] })}
          >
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
          "f-model",
          (p) => (
            <select {...p} className="control" value={line.modelId} onChange={(e) => onChange({ modelId: e.target.value })}>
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
          model ? `$${model.standard.inputPerM} in, $${model.standard.outputPerM} out per 1M tokens` : undefined,
        )}
        {field("requests", "Requests a month", "f-requests", numberInput("requests"))}
        {field("inputTokens", "Input tokens per request", "f-in", numberInput("inputTokens"), "Whole prompt, system prompt included.")}
        {field("outputTokens", "Output tokens per request", "f-out", numberInput("outputTokens"), "Average length of the reply.")}
        {field("taskType", "Task", "f-task", (p) => (
          <select {...p} className="control" value={line.taskType} onChange={(e) => onChange({ taskType: e.target.value as TaskType })}>
            {Object.entries(TASK_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        ))}
        {field("quality", "Quality bar", "f-quality", (p) => (
          <select
            {...p}
            className="control"
            value={line.quality}
            onChange={(e) => onChange({ quality: e.target.value as QualityRequirement })}
          >
            {Object.entries(QUALITY_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        ))}
        {field(
          "prefixPct",
          "Repeated prompt prefix (%)",
          "f-prefix",
          percentInput("prefixPct"),
          "Share of each prompt that never changes.",
        )}
        {field("batchPct", "Can wait 24 hours (%)", "f-batch", percentInput("batchPct"), "Share of requests with no one waiting.")}
      </div>
    </>
  );
}
