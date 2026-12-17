import { describe, expect, it } from "vitest";
import { EXAMPLE } from "./example";
import { MAX_CODE_LENGTH, decodeWorkload, encodeWorkload } from "./share";

const withoutIds = (w: { lines: { id: string }[] }) => w.lines.map((l) => ({ ...l, id: "" }));

describe("share codes", () => {
  it("round-trips a workload exactly, except for the internal line ids", () => {
    const decoded = decodeWorkload(encodeWorkload(EXAMPLE));
    expect(decoded).not.toBeNull();
    expect(withoutIds(decoded!)).toEqual(withoutIds(EXAMPLE));
  });

  it("is URL-safe and keeps non-ASCII labels", () => {
    const w = { lines: [{ ...EXAMPLE.lines[0], label: "Résumé bot / “quotes” + ünïcode 🚀" }] };
    const code = encodeWorkload(w);
    expect(code).toMatch(/^1\.[A-Za-z0-9_-]+$/);
    expect(decodeWorkload(code)!.lines[0].label).toBe(w.lines[0].label);
  });

  it("rejects malformed, foreign and oversized codes instead of throwing", () => {
    const good = encodeWorkload(EXAMPLE);
    for (const bad of ["", "1.", "2" + good.slice(1), "1.@@@", "1.e30", `${good}.x`, "1." + btoa("{}"), "1." + "A".repeat(MAX_CODE_LENGTH)]) {
      expect(decodeWorkload(bad)).toBeNull();
    }
  });

  it("validates decoded numbers with the form's schema", () => {
    const tamper = (row: unknown[]) => "1." + btoa(JSON.stringify([row])).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
    const ok = ["Chat", 1, "claude-fable-5-2", 1000, 100, 100, 0, 1, 0.5, 0];
    expect(decodeWorkload(tamper(ok))).not.toBeNull();
    expect(decodeWorkload(tamper([...ok.slice(0, 3), -5, ...ok.slice(4)]))).toBeNull();
    expect(decodeWorkload(tamper([...ok.slice(0, 8), 1.5, 0]))).toBeNull();
    expect(decodeWorkload(tamper([...ok.slice(0, 1), 99, ...ok.slice(2)]))).toBeNull();
  });
});
