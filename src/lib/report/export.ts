import { LEVER_ORDER, type Lever } from "../engine/cost";
import { CHECKED } from "../pricing/catalog";
import type { Report } from "./report";

/**
 * The report as files: CSV for a spreadsheet, JSON for a script. Both are built from the
 * same Report the page shows, so the downloaded figures match the screen to the cent.
 */

const LEVER_COLUMN: Record<Lever, string> = {
  downgrade: "Downgrade saving ($/mo)",
  caching: "Caching saving ($/mo)",
  batch: "Batch saving ($/mo)",
  routing: "Routing saving ($/mo)",
  committed: "Committed capacity saving ($/mo)",
};

/** Quotes a cell when it holds a comma, quote or line break; neutralises spreadsheet formulas. */
export function csvCell(value: string | number): string {
  if (typeof value === "number") return Number.isFinite(value) ? String(Math.round(value * 100) / 100) : "";
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

const row = (cells: (string | number)[]) => cells.map(csvCell).join(",");

export function reportCsv(report: Report): string {
  const head = [
    "Workload",
    "Task",
    "Requests a month",
    "Current model",
    "Current cost ($/mo)",
    "Recommended model",
    "Optimised cost ($/mo)",
    "Saving ($/mo)",
    ...LEVER_ORDER.map((l) => LEVER_COLUMN[l]),
    "Reason",
  ];
  const lines = report.lines.map(({ line, result }, i) => {
    const name = line.label.trim() || `Line ${i + 1}`;
    if (result.status !== "ok") {
      return row([name, line.taskType, line.requestsPerMonth, line.modelId, "", "", "", "", ...LEVER_ORDER.map(() => ""), "No price for this model; left out of the totals."]);
    }
    return row([
      name,
      line.taskType,
      line.requestsPerMonth,
      result.currentModel.name,
      result.currentMonthly,
      result.finalModel.name,
      result.optimisedMonthly,
      result.currentMonthly - result.optimisedMonthly,
      ...LEVER_ORDER.map((l) => result.levers.find((x) => x.lever === l)?.saving ?? 0),
      result.reason,
    ]);
  });
  const e = report.estimate;
  const total = row([
    "Total",
    "",
    "",
    "",
    e.currentMonthly,
    "",
    e.optimisedMonthly,
    e.monthlySaving,
    ...LEVER_ORDER.map((l) => e.leverTotals.find((x) => x.lever === l)?.saving ?? 0),
    `Annual saving ${Math.round(e.annualSaving)}. List prices checked ${CHECKED}.`,
  ]);
  const out = [row(head), ...lines, total];
  if (e.unverified.lines.length > 0) {
    out.push("", row(["Not counted in the total: routing savings no benchmark backs yet"]));
    out.push(row(["Workload", "Simple requests to", "Share", "Rest stays on", "Possible saving ($/mo)", "Why it is uncertain"]));
    for (const u of e.unverified.lines) {
      const i = report.lines.findIndex((l) => l.line.id === u.lineId);
      const name = report.lines[i]?.line.label.trim() || `Line ${i + 1}`;
      out.push(row([name, u.simpleRequests.model.name, `${Math.round(u.simpleRequests.share * 100)}%`, u.remainingRequests.model.name, u.monthly, u.uncertainBecause]));
    }
  }
  return out.join("\r\n") + "\r\n";
}

export function reportJson(report: Report, url: string): string {
  const e = report.estimate;
  return JSON.stringify(
    {
      tool: "BillTrim",
      url,
      pricesChecked: CHECKED,
      currency: "USD",
      monthly: { current: e.currentMonthly, optimised: e.optimisedMonthly, saving: e.monthlySaving },
      annualSaving: e.annualSaving,
      savingShare: report.savingShare,
      leverOrder: LEVER_ORDER,
      leverTotals: e.leverTotals,
      notCounted: { monthly: e.unverified.monthly, lines: e.unverified.lines.map((u) => ({ ...u, simpleRequests: { model: u.simpleRequests.model.id, share: u.simpleRequests.share }, remainingRequests: { model: u.remainingRequests.model.id, share: u.remainingRequests.share } })) },
      lines: report.lines.map(({ line, result, comparison }) => ({
        workload: line,
        ...(result.status === "ok"
          ? {
              currentModel: result.currentModel.id,
              recommendedModel: result.finalModel.id,
              currentMonthly: result.currentMonthly,
              optimisedMonthly: result.optimisedMonthly,
              levers: result.levers,
              reason: result.reason,
              topOptions: comparison?.options.map((o) => ({ model: o.model.id, role: o.role, monthlyCost: o.monthlyCost, recommended: o.recommended, tradeoff: o.tradeoff })) ?? [],
            }
          : { status: result.status }),
      })),
    },
    null,
    2,
  );
}
