/**
 * Limits for the intake route: a few calls per visitor, and a daily ceiling for the whole
 * site so a flood can never run up the Gemini bill.
 *
 * Counts live in memory, so each server instance keeps its own. That is enough for one
 * small deployment; the daily ceiling is set well under the free tier's limit to leave
 * room for several instances.
 */

export interface RateLimitOptions {
  /** Calls one visitor may make per window. */
  perVisitor: number;
  windowMs: number;
  /** Calls the whole site may make per UTC day. */
  perDay: number;
  now?: () => number;
}

export type RateDecision = { ok: true } | { ok: false; scope: "visitor" | "site"; retryAfterSec: number };

const DAY_MS = 86_400_000;
/** Above this many tracked visitors, forget the ones whose window has passed. */
const PRUNE_AT = 5_000;

export function createRateLimiter({ perVisitor, windowMs, perDay, now = Date.now }: RateLimitOptions) {
  const visitors = new Map<string, number[]>();
  let day = Math.floor(now() / DAY_MS);
  let dayCount = 0;

  const prune = (t: number) => {
    for (const [key, stamps] of visitors) {
      if (stamps.every((s) => t - s >= windowMs)) visitors.delete(key);
    }
  };

  return {
    /** Records a call if it is allowed. A refused call is not counted. */
    take(visitor: string): RateDecision {
      const t = now();
      const today = Math.floor(t / DAY_MS);
      if (today !== day) {
        day = today;
        dayCount = 0;
      }
      if (dayCount >= perDay) {
        return { ok: false, scope: "site", retryAfterSec: Math.ceil(((today + 1) * DAY_MS - t) / 1000) };
      }

      const recent = (visitors.get(visitor) ?? []).filter((s) => t - s < windowMs);
      if (recent.length >= perVisitor) {
        visitors.set(visitor, recent);
        return { ok: false, scope: "visitor", retryAfterSec: Math.ceil((recent[0] + windowMs - t) / 1000) };
      }

      if (visitors.size >= PRUNE_AT) prune(t);
      recent.push(t);
      visitors.set(visitor, recent);
      dayCount += 1;
      return { ok: true };
    },
  };
}

/** The visitor's address as the host reports it. Vercel puts the client first in x-forwarded-for. */
export function visitorKey(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || headers.get("x-real-ip")?.trim() || "unknown";
}
