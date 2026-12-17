"use client";

import { useLayoutEffect, useState, useSyncExternalStore } from "react";
import type { Report } from "@/lib/report/report";
import CalcSequence from "../calc-sequence";
import { SCAN_KEY, readScan, wantsSequence } from "../scan";

const noop = () => () => {};

/**
 * Plays the calculator sequence over the dashboard when this report was just trimmed in
 * this tab (see scan.ts). While it runs the dashboard's own entrance waits, so the charts
 * draw in once the calculator has flipped away.
 */
export default function ScanGate({ code, report }: { code: string; report: Report }) {
  const run = useSyncExternalStore(
    noop,
    () => {
      const scan = readScan();
      return scan && scan.code === code && wantsSequence() ? scan.run : null;
    },
    () => null,
  );
  const [played, setPlayed] = useState<string | null>(null);
  const active = run !== null && run !== played;

  useLayoutEffect(() => {
    if (!active) return;
    const root = document.documentElement;
    root.dataset.scanning = "1";
    window.scrollTo(0, 0);
    // The sequence is a modal dialog: keep Tab inside it.
    const behind = [...document.querySelectorAll<HTMLElement>(".db-top, .db-shell, .db > .skip")];
    behind.forEach((el) => (el.inert = true));
    return () => {
      delete root.dataset.scanning;
      behind.forEach((el) => (el.inert = false));
    };
  }, [active]);

  if (!active) return null;
  return (
    <CalcSequence
      key={run}
      report={report}
      onCovered={() => window.scrollTo(0, 0)}
      onDone={() => {
        try {
          sessionStorage.removeItem(SCAN_KEY);
        } catch {
          // Storage blocked: nothing to clear.
        }
        setPlayed(run);
        document.getElementById("ov-h")?.focus({ preventScroll: true });
      }}
    />
  );
}
