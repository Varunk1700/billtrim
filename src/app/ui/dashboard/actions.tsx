"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Workload } from "@/lib/workload/schema";

/**
 * Share, download and edit. The files are built in the browser from the workload on
 * click, so a page view never carries them.
 */
export default function Actions({ code, workload }: { code: string; workload: Workload }) {
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const menu = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(t);
  }, [copied]);

  const close = () => menu.current?.removeAttribute("open");

  const download = async (kind: "csv" | "json") => {
    const [{ buildReport }, { reportCsv, reportJson }] = await Promise.all([import("@/lib/report/report"), import("@/lib/report/export")]);
    const report = buildReport(workload);
    const text = kind === "csv" ? reportCsv(report) : reportJson(report, `${location.origin}/r/${code}`);
    const type = kind === "csv" ? "text/csv;charset=utf-8" : "application/json";
    const ext = kind;
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `billtrim-report-${new Date().toLocaleDateString("en-CA")}.${ext}`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    close();
  };

  const print = () => {
    close();
    // Print every closed row open, then put them back.
    const shut = [...document.querySelectorAll<HTMLDetailsElement>(".db details:not([open])")].filter((d) => d !== menu.current);
    shut.forEach((d) => (d.open = true));
    window.addEventListener("afterprint", () => shut.forEach((d) => (d.open = false)), { once: true });
    window.print();
  };

  const copy = async () => {
    const url = `${location.origin}/r/${code}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      window.prompt("Copy this link", url);
    }
  };

  const edit = async () => {
    const [{ draftFromWorkload, serializeDraft }, { DRAFT_STORAGE_KEY }] = await Promise.all([import("@/lib/workload/draft"), import("@/lib/workload/draft-store")]);
    try {
      const next = serializeDraft(draftFromWorkload(workload));
      const saved = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (saved && saved !== next && !window.confirm("Replace the workload saved in this browser with this report's workload?")) return;
      localStorage.setItem(DRAFT_STORAGE_KEY, next);
    } catch {
      // Storage blocked: the form opens with whatever it has.
    }
    router.push("/plan");
  };

  return (
    <div className="db-actions">
      <button type="button" className="dbtn" onClick={copy}>
        {copied ? "Link copied" : "Copy link"}
      </button>
      <span className="sr-only" role="status">
        {copied ? "Link copied to the clipboard" : ""}
      </span>
      <details className="dmenu" ref={menu}>
        <summary className="dbtn dbtn--signal">Download</summary>
        <div className="dmenu__list" role="group" aria-label="Download the report">
          <button type="button" onClick={() => download("csv")}>
            Spreadsheet <small>.csv</small>
          </button>
          <button type="button" onClick={() => download("json")}>
            Data <small>.json</small>
          </button>
          <button type="button" onClick={print}>
            Save as PDF <small>print</small>
          </button>
        </div>
      </details>
      <button type="button" className="dbtn dbtn--ghost" onClick={edit}>
        Edit workload
      </button>
    </div>
  );
}
