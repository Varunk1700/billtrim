"use client";

import { useId, useRef, useState } from "react";
import type { IntakeField } from "@/lib/intake/intake";
import type { Workload } from "@/lib/workload/schema";

export interface IntakeFill {
  workload: Workload;
  assumed: Record<string, IntakeField[]>;
  questions: string[];
}

interface Props {
  /** Replaces the form's lines. Returns an undo for the previous lines. */
  onFill: (fill: IntakeFill) => () => void;
}

const MIN = 20;
const MAX = 4000;
/** The route allows 30 s; give up a little after that. */
const CLIENT_TIMEOUT_MS = 32_000;

const EXAMPLE =
  "Support chat on Claude Sonnet 5.5, about 2,000 conversations a day, each with a 3k token system prompt. " +
  "Plus a nightly job tagging 50k tickets with GPT-6 Luna, nobody waits for it.";

type State =
  | { kind: "idle" }
  | { kind: "busy" }
  | { kind: "error"; message: string }
  | { kind: "done"; lines: number; guessed: number; questions: string[]; undo: () => void };

/**
 * "Describe your usage": plain English in, form lines out. The model only fills the form;
 * the user still checks every number there before anything is priced.
 */
export default function IntakeBox({ onFill }: Props) {
  const id = useId();
  const [text, setText] = useState("");
  const [state, setState] = useState<State>({ kind: "idle" });
  const abort = useRef<AbortController | null>(null);
  const length = text.trim().length;

  const submit = async () => {
    if (length < MIN || state.kind === "busy") return;
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    const timer = setTimeout(() => ctrl.abort(), CLIENT_TIMEOUT_MS);
    setState({ kind: "busy" });
    try {
      const res = await fetch("/api/intake", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ description: text }),
        signal: ctrl.signal,
      });
      const body = await res.json().catch(() => null);
      if (!body?.ok) {
        setState({ kind: "error", message: body?.message ?? "Something went wrong. Fill the form below instead." });
        return;
      }
      const fill = body as IntakeFill;
      const undo = onFill(fill);
      const guessed = Object.values(fill.assumed).reduce((n, f) => n + f.length, 0);
      setState({ kind: "done", lines: fill.workload.lines.length, guessed, questions: fill.questions, undo });
      requestAnimationFrame(() => document.getElementById("workload-form")?.scrollIntoView({ behavior: "smooth", block: "start" }));
    } catch {
      setState({
        kind: "error",
        message: ctrl.signal.aborted ? "That took too long. Try a shorter description, or fill the form below." : "Couldn't reach BillTrim. Check your connection and try again.",
      });
    } finally {
      clearTimeout(timer);
    }
  };

  return (
    <form
      className="intake"
      aria-labelledby={`${id}-title`}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="intake__head">
        <h2 id={`${id}-title`} className="intake__title">
          Describe your usage
        </h2>
        <span className="intake__or mono">or fill the lines below yourself</span>
      </div>
      <label htmlFor={`${id}-text`} className="sr-only">
        Describe your LLM usage in plain English
      </label>
      <textarea
        id={`${id}-text`}
        className="control intake__text"
        rows={4}
        maxLength={MAX}
        placeholder={EXAMPLE}
        value={text}
        aria-describedby={`${id}-hint`}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="intake__bar">
        <span id={`${id}-hint`} className="intake__hint">
          Name each model, how often it runs and how long the prompts are. Sent to Google Gemini to fill the form, not stored.
        </span>
        <span className="intake__count mono" aria-hidden="true">
          {length.toLocaleString("en-US")}/{MAX.toLocaleString("en-US")}
        </span>
        <button type="submit" className="btn btn--ghost btn--small" disabled={length < MIN || state.kind === "busy"} aria-busy={state.kind === "busy" || undefined}>
          {state.kind === "busy" ? "Reading it…" : "Fill the form"}
        </button>
      </div>

      <div className="intake__status" role="status" aria-live="polite">
        {state.kind === "error" && <p className="intake__err">{state.message}</p>}
        {state.kind === "done" && (
          <div className="intake__done">
            <div className="intake__row">
              <p>
                Filled {state.lines === 1 ? "1 line" : `${state.lines} lines`}.{" "}
                {state.guessed > 0
                  ? `${state.guessed === 1 ? "One value is a guess" : `${state.guessed} values are guesses`}, marked “guess” below. Check them before you trim.`
                  : "Check the numbers before you trim."}
              </p>
              <button
                type="button"
                className="textbtn"
                onClick={() => {
                  state.undo();
                  setState({ kind: "idle" });
                }}
              >
                Undo the fill
              </button>
            </div>
            {state.questions.length > 0 && (
              <>
                <p className="intake__qhead">Worth checking:</p>
                <ul className="intake__qs">
                  {state.questions.map((q) => (
                    <li key={q}>{q}</li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
      </div>
    </form>
  );
}
