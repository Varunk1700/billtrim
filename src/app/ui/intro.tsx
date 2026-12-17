"use client";

import { Fragment, useEffect } from "react";

/**
 * The opening: a calculator spins in out of the dark, types today's bill for the example
 * workload, subtracts the saving, lands on the trimmed bill and the percentage, then the
 * camera dives into its display and the page appears. About 4.6 s on every full load
 * (the head script in layout.tsx decides); under reduced motion it fades in, types and
 * fades out without spinning. Skippable with the button, a click or any key. Every figure is a real engine run on the example workload.
 *
 * The motion is all CSS, timed from first paint, so it starts before this script loads.
 * This component only ends it: on time, or early on a skip.
 */

/** A backstop in case the dive animation never reports (ms after this script runs). */
/** How long the result and the cut stay on the display before the camera moves on. */
const HOLD_MS = 650;

const KEYS = ["C", "±", "%", "÷", "7", "8", "9", "×", "4", "5", "6", "−", "1", "2", "3", "+", "0", "00", ".", "="];
const OPS = new Set(["÷", "×", "−", "+", "="]);

interface Frame {
  text: string;
  /** What the figure is, shown above it on the display. */
  tag: string;
  at: number;
  kind?: "label" | "result" | "cut";
}

export interface IntroFigures {
  /** Whole dollars a month, digits only: "4412". */
  today: number;
  saving: number;
  trimmed: number;
  /** "88%". */
  cut: string;
}

const fmt = (n: number) => n.toLocaleString("en-US");

/**
 * A display frame is hidden by default and shown only while its animation runs, from
 * `from` to `to`; the last one stays. One plain animation per frame: stacking an "on"
 * and an "off" animation left every middle frame hidden in Chrome.
 */
const show = (from: number, to?: number) =>
  to === undefined ? `lcd-show 1ms linear ${from}ms forwards` : `lcd-show ${to - from}ms linear ${from}ms`;

/**
 * Builds the display frames and key presses for one run, and when the camera dives.
 * Typing starts once the spin has settled, and each total is held long enough to read.
 */
function timeline({ today, saving, trimmed, cut }: IntroFigures) {
  const frames: Frame[] = [{ text: "0", tag: "EXAMPLE · $/MONTH", at: 0 }];
  const presses: Record<string, number[]> = {};
  const press = (key: string, at: number) => (presses[key] ??= []).push(at);
  let t = 1250;
  const type = (n: number, tag: string) => {
    const digits = String(n);
    for (let i = 0; i < digits.length; i++) {
      press(digits[i], t);
      frames.push({ text: fmt(Number(digits.slice(0, i + 1))), tag, at: t + 40 });
      t += 100;
    }
  };
  type(today, "TODAY · $/MONTH");
  t += 300;
  press("−", t);
  frames.push({ text: "−", tag: "MINUS THE SAVING", at: t + 40, kind: "label" });
  t += 240;
  type(saving, "SAVING · $/MONTH");
  t += 200;
  press("=", t);
  frames.push({ text: fmt(trimmed), tag: "TRIMMED · $/MONTH", at: t + 40, kind: "result" });
  t += 40 + HOLD_MS;
  frames.push({ text: `−${cut}`, tag: "CUT FROM THE BILL", at: t, kind: "cut" });
  return { frames, presses, dive: t + HOLD_MS };
}

export default function Intro({ figures }: { figures: IntroFigures }) {
  const { frames, presses, dive } = timeline(figures);
  const lastFrame = Math.max(...frames.map((f) => f.at));

  useEffect(() => {
    const root = document.documentElement;
    if (root.dataset.intro !== "play") return;
    const end = () => {
      if (root.dataset.intro === "play") root.dataset.intro = "done";
    };
    // End when the camera's dive into the display finishes. The CSS timeline starts at first
    // paint and this script may run later, so ask the animation itself rather than timing it.
    const diveAnim = document
      .querySelector(".intro__rig")
      ?.getAnimations()
      .find((a) => (a as CSSAnimation).animationName === "rig-dive");
    diveAnim?.finished.then(end, end);
    // Under reduced motion there is no dive to wait for: end once the display has shown
    // the cut, with a moment to read it.
    const calm = root.dataset.motion === "calm";
    const timer = window.setTimeout(end, calm ? lastFrame + 900 : dive + 1500);
    // Tab, Esc, Enter or Space ends it, so keyboard focus never lands behind the overlay.
    // (Not focus events: the browser and dev tools move focus on load, which ended the
    // intro before the display had typed anything.)
    const onKey = (e: KeyboardEvent) => {
      if (["Tab", "Escape", "Enter", " "].includes(e.key)) end();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
      // Coming back to this page later must not replay the fade-out over the first frame.
      if (root.dataset.intro === "done") root.dataset.intro = "seen";
    };
  }, [lastFrame, dive]);

  const skip = () => {
    const root = document.documentElement;
    if (root.dataset.intro === "play") root.dataset.intro = "done";
  };

  return (
    <div className="intro" onClick={skip} style={{ "--dive": `${dive}ms` } as React.CSSProperties}>
      <div className="intro__scene" aria-hidden="true">
        <div className="intro__glow" />
        <div className="intro__floor" />
        <div className="intro__rig">
          <div className="c3d">
            <div className="c3d__face c3d__face--front">
              <div className="c3d__brand">
                <span>BillTrim</span>
                <span>BT-26</span>
              </div>
              <div className="c3d__lcd">
                <span className="c3d__ghost" />
                {frames.map((f, i) => {
                  const next = frames[i + 1];
                  const anim = show(f.at, next?.at);
                  // The tag only changes when the figure changes meaning, so it doesn't flicker.
                  const tagStarts = i === 0 || frames[i - 1].tag !== f.tag;
                  let tagEnd = i + 1;
                  while (tagEnd < frames.length && frames[tagEnd].tag === f.tag) tagEnd++;
                  const tagAnim = show(f.at, frames[tagEnd]?.at);
                  return (
                    <Fragment key={i}>
                      {tagStarts && (
                        <span className="c3d__tag" style={{ animation: tagAnim }}>
                          {f.tag}
                        </span>
                      )}
                      <span className={`c3d__val${f.kind ? ` c3d__val--${f.kind}` : ""}`} style={{ animation: anim }}>
                        {f.text}
                      </span>
                    </Fragment>
                  );
                })}
              </div>
              <div className="c3d__keys">
                {KEYS.map((k) => {
                  const at = presses[k];
                  return (
                    <span
                      key={k}
                      className={`c3d__key${OPS.has(k) ? " c3d__key--op" : ""}${k === "=" ? " c3d__key--eq" : ""}`}
                      style={at ? { animation: at.map((ms) => `key-press 170ms ease-out ${ms}ms`).join(", ") } : undefined}
                    >
                      {k}
                    </span>
                  );
                })}
              </div>
            </div>
            <div className="c3d__face c3d__face--back" />
            <div className="c3d__face c3d__face--left" />
            <div className="c3d__face c3d__face--right" />
            <div className="c3d__face c3d__face--top" />
            <div className="c3d__face c3d__face--bottom" />
          </div>
        </div>
      </div>
      <p className="intro__line mono" aria-hidden="true">
        Example workload · ${fmt(figures.today)} a month at list price
      </p>
      <button type="button" className="intro__skip mono" onClick={skip}>
        Skip intro <kbd>Esc</kbd>
      </button>
    </div>
  );
}
