"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState, useSyncExternalStore, useTransition } from "react";
import type { IntakeField } from "@/lib/intake/intake";
import { buildReport } from "@/lib/report/report";
import { MAX_CODE_LENGTH, encodeWorkload } from "@/lib/report/share";
import { draftFromWorkload, toWorkload, type DraftField, type LineErrors } from "@/lib/workload/draft";
import { draftStore } from "@/lib/workload/draft-store";
import { SCAN_KEY, scanValue, wantsSequence } from "./scan";
import IntakeBox, { type IntakeFill } from "./intake-box";
import WorkloadForm from "./workload-form";

/** The intake's field names as the form's. */
const FORM_FIELD: Record<IntakeField, DraftField> = {
  requestsPerMonth: "requests",
  avgInputTokens: "inputTokens",
  avgOutputTokens: "outputTokens",
  taskType: "taskType",
  quality: "quality",
  cachedPrefixShare: "prefixPct",
  batchableShare: "batchPct",
};

/**
 * Step 1 of 3. The form, saved to this browser as it is typed. A valid "Trim my bill"
 * opens the report at its own share URL; the calculator sequence plays there.
 */
export default function PlanFlow() {
  const router = useRouter();
  const store = draftStore();
  const draft = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
  const [showAll, setShowAll] = useState(false);
  const [tooLong, setTooLong] = useState(false);
  const [pending, startTransition] = useTransition();
  const [guessed, setGuessed] = useState<Record<string, DraftField[]>>({});

  const fill = useCallback(
    ({ workload, assumed }: IntakeFill) => {
      const before = store.getSnapshot();
      const beforeGuessed = guessed;
      store.set(draftFromWorkload(workload));
      setGuessed(Object.fromEntries(Object.entries(assumed).map(([lineId, fields]) => [lineId, fields.map((f) => FORM_FIELD[f])])));
      setShowAll(false);
      return () => {
        store.set(before);
        setGuessed(beforeGuessed);
      };
    },
    [store, guessed],
  );
  const edited = useCallback((lineId: string, fields: DraftField[]) => {
    setGuessed((g) => {
      const left = g[lineId]?.filter((f) => !fields.includes(f));
      if (!left || left.length === g[lineId].length) return g;
      return { ...g, [lineId]: left };
    });
  }, []);

  const checked = useMemo(() => toWorkload(draft), [draft]);
  const errors: Record<string, LineErrors> = checked.ok ? {} : checked.errors;
  const lineCosts = useMemo(() => {
    if (!checked.ok) return null;
    const report = buildReport(checked.workload);
    return Object.fromEntries(report.lines.map((l) => [l.line.id, l.result.status === "ok" ? l.result.currentMonthly : 0]));
  }, [checked]);

  const trim = () => {
    setShowAll(true);
    if (!checked.ok) return;
    const code = encodeWorkload(checked.workload);
    if (code.length > MAX_CODE_LENGTH) {
      setTooLong(true);
      return;
    }
    setTooLong(false);
    try {
      if (wantsSequence()) sessionStorage.setItem(SCAN_KEY, scanValue(code));
      else sessionStorage.removeItem(SCAN_KEY);
    } catch {
      // Storage blocked: the report still opens, just without the sequence.
    }
    startTransition(() => router.push(`/r/${code}`));
  };

  return (
    <div className="plan">
      <a className="skip" href="#workload">
        Skip to the workload form
      </a>
      <header className="wrap top">
        <Link className="mark" href="/" aria-label="BillTrim home">
          <span className="mark__glyph" aria-hidden="true" />
          BillTrim
        </Link>
        <ol className="steps mono" aria-label="Progress">
          <li aria-current="step">
            <span>1</span> Describe
          </li>
          <li>
            <span>2</span> Scan
          </li>
          <li>
            <span>3</span> Report
          </li>
        </ol>
      </header>
      <main>
        <section id="workload" className="section plan__section" aria-labelledby="workload-title">
          <div className="wrap">
            <div className="section__head">
              <div>
                <p className="eyebrow">Your workload</p>
                <h1 id="workload-title" className="display">
                  One line per job your models do.
                </h1>
              </div>
              <p>
                A support bot on one model and a nightly tagging job on another are two lines. Rough numbers are fine: traffic that is 10% off
                moves the saving by about 10%. Everything stays in this browser until you open the report.
              </p>
            </div>
            <IntakeBox onFill={fill} />
            <WorkloadForm
              store={store}
              guessed={guessed}
              onEdited={edited}
              draft={draft}
              errors={errors}
              lineCosts={lineCosts}
              showAll={showAll}
              busy={pending}
              onReset={() => {
                setShowAll(false);
                setGuessed({});
              }}
              onTrim={trim}
            />
            <p className="plan__alert" role="alert">
              {tooLong ? "This workload is too long to fit in a report link. Shorten some line names and try again." : ""}
            </p>
          </div>
        </section>
      </main>
      <footer className="wrap foot">
        <span>BillTrim estimates from providers&apos; published list prices. Not affiliated with any model provider.</span>
        <Link className="link" href="/">
          Back to the start
        </Link>
      </footer>
    </div>
  );
}
