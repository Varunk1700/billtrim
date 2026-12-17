import { ImageResponse } from "next/og";
import { CHECKED } from "@/lib/pricing/catalog";
import { buildReport } from "@/lib/report/report";
import { decodeWorkload } from "@/lib/report/share";
import { day, percent, usd } from "../../ui/format";

export const alt = "A BillTrim savings report: what this LLM workload costs today and trimmed";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** The share card: the saving, big, so the link preview carries the number. */
export default async function Image({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const workload = decodeWorkload(code);
  const report = workload ? buildReport(workload) : null;
  const e = report?.estimate;
  const lean = !e || report!.verdict === "efficient";
  const keep = e && e.currentMonthly > 0 ? e.optimisedMonthly / e.currentMonthly : 1;

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72, background: "#0b0b0a", color: "#f3f0e8", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 28, color: "#b3ada1" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14, color: "#f3f0e8", fontWeight: 700 }}>
            <div style={{ width: 22, height: 28, border: "3px solid #f3f0e8", borderBottom: "0", display: "flex" }} />
            BillTrim
          </div>
          <div style={{ display: "flex" }}>LLM API cost report, list prices {day(CHECKED)}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: 36, color: "#b3ada1" }}>{lean ? "Not worth a migration yet" : "Could save, a year"}</div>
          <div style={{ fontSize: lean ? 120 : 190, fontWeight: 800, letterSpacing: -6, color: lean ? "#f3f0e8" : "#3ecf74", lineHeight: 1 }}>
            {e ? (lean ? usd(e.currentMonthly) + "/mo" : usd(e.annualSaving)) : "Report"}
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ display: "flex", height: 26, width: "100%", background: "#1b1a17", borderRadius: 13, overflow: "hidden" }}>
            <div style={{ display: "flex", width: `${Math.max(2, keep * 100)}%`, background: "#f3f0e8" }} />
            <div style={{ display: "flex", flex: 1, background: "#f0a830" }} />
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 30 }}>
            <span>{e ? `${usd(e.currentMonthly)} a month today, ${usd(e.optimisedMonthly)} trimmed` : "billtrim"}</span>
            <span style={{ color: "#f0a830", fontWeight: 700 }}>{report ? `−${percent(report.savingShare)}` : ""}</span>
          </div>
        </div>
      </div>
    ),
    size,
  );
}
