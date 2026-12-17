"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MODELS } from "@/lib/pricing/catalog";
import { waterfall } from "@/lib/report/charts";
import type { Report } from "@/lib/report/report";
import { compact, percent, usd } from "./format";
import { SKIP_KEY } from "./scan";

/**
 * The short sequence between "Trim my bill" and the results. The engine has already
 * finished when it starts (it is plain arithmetic, done in the click): this only replays
 * the real figures step by step, so each status line shows what that step actually did
 * and the display lands on the real trimmed bill. About 3.3 s on a desktop, 2 s on a
 * phone, skippable with the button or Esc. Under reduced motion the flip becomes a fade.
 */


interface Frame {
  message: string;
  /** Monthly spend on the display once this step is done. */
  value: number;
  detail: string;
}

const PROVIDER_COUNT = new Set(MODELS.map((m) => m.provider)).size;

function framesFor(report: Report): Frame[] {
  const { estimate } = report;
  const steps = waterfall(estimate);
  const at = (i: number) => steps[i].to;
  const saved = (...idx: number[]) => idx.reduce((s, i) => s + steps[i].saving, 0);
  const priced = report.lines.filter((l) => l.result.status === "ok");
  const switched = priced.filter((l) => l.result.status === "ok" && l.result.finalModel !== l.result.currentModel).length;
  const requests = priced.reduce((s, l) => s + l.line.requestsPerMonth, 0);
  const cut = (n: number) => (n > 0 ? `−${usd(n)}` : "$0");
  const routing = saved(3);
  return [
    {
      message: "Analysing your AI workload",
      value: estimate.currentMonthly,
      detail: `${priced.length} ${priced.length === 1 ? "line" : "lines"}, ${compact(requests)} requests`,
    },
    { message: "Comparing model prices", value: estimate.currentMonthly, detail: `${MODELS.length} models, ${PROVIDER_COUNT} providers` },
    {
      message: "Evaluating model quality",
      value: at(0),
      detail: switched ? `${switched} of ${priced.length} switch, ${cut(saved(0))}` : "No switch clears your bar",
    },
    { message: "Calculating caching and batch savings", value: at(2), detail: cut(saved(1, 2)) },
    {
      message: "Evaluating model routing",
      value: at(3),
      detail:
        routing > 0 ? cut(routing) : estimate.unverified.monthly > 0 ? `$0 counted, ${usd(estimate.unverified.monthly)} kept apart` : "$0",
    },
    { message: "Applying committed capacity", value: estimate.optimisedMonthly, detail: cut(saved(4)) },
  ];
}

const KEYS = ["C", "M+", "%", "÷", "7", "8", "9", "×", "4", "5", "6", "−", "1", "2", "3", "+", "0", ".", "="];
/** The key that lights up at each step, then "=" for the result. */
const PRESS = ["C", "M+", "×", "−", "−", "%"];

type Phase = "in" | "run" | "result" | "out";

export default function CalcSequence({ report, onCovered, onDone }: { report: Report; onCovered: () => void; onDone: () => void }) {
  const [lite] = useState(() => matchMedia("(max-width: 639px)").matches);
  const [frames] = useState(() => framesFor(report));
  const [phase, setPhase] = useState<Phase>("in");
  const [step, setStep] = useState(-1);
  const [display, setDisplay] = useState(0);
  const shown = useRef(0);
  const finished = useRef(false);
  const covered = useRef(false);
  const timers = useRef<number[]>([]);
  const skipBtn = useRef<HTMLButtonElement>(null);
  // The parent's callbacks, kept in a ref so a parent re-render never restarts the timeline.
  const parent = useRef({ onCovered, onDone });
  useEffect(() => {
    parent.current = { onCovered, onDone };
  });

  const cover = useCallback(() => {
    if (covered.current) return;
    covered.current = true;
    parent.current.onCovered();
  }, []);

  const finish = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    timers.current.forEach(clearTimeout);
    cover();
    parent.current.onDone();
  }, [cover]);

  const skip = useCallback(() => {
    try {
      sessionStorage.setItem(SKIP_KEY, "1");
    } catch {}
    finish();
  }, [finish]);

  // The timeline. Every figure it shows was worked out before it started.
  useEffect(() => {
    const stepMs = lite ? 230 : 380;
    const start = lite ? 180 : 300;
    const hold = lite ? 420 : 620;
    const out = lite ? 300 : 480;
    const at = (ms: number, fn: () => void) => timers.current.push(window.setTimeout(fn, ms));
    at(200, cover);
    at(start - 60, () => setPhase("run"));
    frames.forEach((_, i) => at(start + i * stepMs, () => setStep(i)));
    const resultAt = start + frames.length * stepMs;
    at(resultAt, () => {
      setStep(frames.length);
      setPhase("result");
    });
    at(resultAt + hold, () => setPhase("out"));
    at(resultAt + hold + out, finish);
    const list = timers.current;
    return () => list.forEach(clearTimeout);
  }, [frames, lite, cover, finish]);

  // The display rolls to each step's figure.
  useEffect(() => {
    if (step < 0) return;
    const target = step < frames.length ? frames[step].value : report.estimate.optimisedMonthly;
    const from = shown.current;
    const dur = lite ? 180 : 300;
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - t0) / dur);
      const v = from + (target - from) * (1 - Math.pow(1 - t, 3));
      shown.current = v;
      setDisplay(v);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [step, frames, lite, report]);

  useEffect(() => {
    skipBtn.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") skip();
    };
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      root.style.overflow = overflow;
    };
  }, [skip]);

  const { estimate } = report;
  const result = phase === "result" || phase === "out";
  const pressed = result ? "=" : step >= 0 ? PRESS[step] : null;
  const lcd = result ? (estimate.monthlySaving > 0 ? `−${percent(report.savingShare)}` : "0%") : usd(Math.max(0, display));

  return (
    <div className={`calcx ${lite ? "calcx--lite" : ""}`} data-phase={phase} role="dialog" aria-modal="true" aria-labelledby="calcx-title">
      <h2 id="calcx-title" className="sr-only">
        Trimming your bill
      </h2>
      <div className="calcx__stage">
        <div className="calc">
          <div className="calc__top" aria-hidden="true">
            <span className="calc__brand">BillTrim</span>
            <span className="calc__model">BT-26 · list prices</span>
          </div>
          <div className="calc__lcd" aria-hidden="true">
            <div className="calc__ind">
              <span className={step >= 0 && !result ? "on" : undefined}>{result ? "Saving" : "Monthly spend"}</span>
              <span className={step >= 2 && !result ? "on" : undefined}>Trim</span>
              <span className={result ? "on" : undefined}>%</span>
            </div>
            <div className="calc__digits">
              <span className="calc__ghost" />
              <span className={`calc__num ${result ? "is-result" : ""}`}>{lcd}</span>
            </div>
            <div className="calc__sub">
              {result ? (
                <>
                  {usd(estimate.currentMonthly)} → {usd(estimate.optimisedMonthly)} a month
                </>
              ) : (
                "a month, at published prices"
              )}
            </div>
          </div>
          {!lite && (
            <div className="calc__keys" aria-hidden="true">
              {KEYS.map((k) => (
                <span
                  key={k}
                  className={`calc__key ${k === "=" ? "calc__key--eq" : ""} ${"−+×÷%".includes(k) ? "calc__key--op" : ""} ${pressed === k ? "is-down" : ""}`}
                >
                  {k}
                </span>
              ))}
            </div>
          )}
        </div>
        <ol className="calcx__log" aria-hidden="true">
          {frames.map((f, i) => (
            <li key={f.message} className={i < step ? "is-done" : i === step ? "is-now" : undefined}>
              <span className="msg">{f.message}</span>
              <span className="det num">{i < step ? f.detail : i === step ? <span className="dots">...</span> : ""}</span>
            </li>
          ))}
        </ol>
      </div>
      <p className="sr-only" aria-live="polite">
        {result
          ? `Done: ${usd(estimate.optimisedMonthly)} a month instead of ${usd(estimate.currentMonthly)}, ${percent(report.savingShare)} less.`
          : ""}
      </p>
      <button ref={skipBtn} type="button" className="calcx__skip" onClick={skip}>
        Skip to results <kbd>Esc</kbd>
      </button>
    </div>
  );
}
