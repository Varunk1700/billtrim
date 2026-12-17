import { describe, expect, it } from "vitest";
import { EXAMPLE } from "./example";
import { csvCell, reportCsv, reportJson } from "./export";
import { buildReport } from "./report";

describe("report export", () => {
  const report = buildReport(EXAMPLE);

  it("writes one CSV row per line plus a header and a total that matches the report", () => {
    const rows = reportCsv(report).trim().split("\r\n");
    expect(rows).toHaveLength(EXAMPLE.lines.length + 2);
    const total = rows[EXAMPLE.lines.length + 1].split(",");
    expect(total[0]).toBe("Total");
    expect(Number(total[4])).toBeCloseTo(report.estimate.currentMonthly, 2);
    expect(Number(total[7])).toBeCloseTo(report.estimate.monthlySaving, 2);
  });

  it("quotes commas and quotes, and defuses spreadsheet formulas", () => {
    expect(csvCell('a, "b"')).toBe('"a, ""b"""');
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell(1.005)).toBe("1");
    expect(csvCell(Number.NaN)).toBe("");
  });

  it("writes JSON whose totals equal the engine's", () => {
    const data = JSON.parse(reportJson(report, "https://example.test/r/x"));
    expect(data.monthly.saving).toBe(report.estimate.monthlySaving);
    expect(data.lines).toHaveLength(EXAMPLE.lines.length);
    expect(data.url).toBe("https://example.test/r/x");
  });
});
