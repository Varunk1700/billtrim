/** Whole dollars from $100 up, cents below; the results never show more precision than the inputs carry. */
export function usd(n: number): string {
  if (n === 0) return "$0";
  const abs = Math.abs(n);
  const [min, max] = abs >= 100 ? [0, 0] : abs >= 1 ? [2, 2] : [2, 3];
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: min, maximumFractionDigits: max });
}

/** 40000 -> "40k", 1200000 -> "1.2M". */
export function compact(n: number): string {
  return n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 }).toLowerCase();
}

/** Never rounds a real saving down to "0%" or up to "100%". */
export function percent(share: number): string {
  const p = share * 100;
  if (p > 0 && p < 0.5) return "<1%";
  if (p < 100 && p >= 99.5) return ">99%";
  return `${Math.round(p)}%`;
}

/** "2026-12-15" -> "15 Dec 2026". */
export function day(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}
