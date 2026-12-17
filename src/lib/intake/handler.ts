import { z } from "zod";
import type { Generate } from "./gemini";
import { visitorKey, type RateDecision } from "./rate-limit";
import { runIntake } from "./run";

/**
 * POST /api/intake, without the framework: takes a Request, returns a Response. The route
 * file only wires in the real model and limiter, so all of this runs in tests.
 */

export const MIN_DESCRIPTION = 20;
export const MAX_DESCRIPTION = 4000;
/** Raw body cap, checked before parsing. JSON escaping can roughly double the text. */
const MAX_BODY = 10_000;

const BodySchema = z.object({ description: z.string().trim().min(MIN_DESCRIPTION).max(MAX_DESCRIPTION) });

export interface IntakeDeps {
  /** Null when no key is configured: the box then says intake is off. */
  generate: Generate | null;
  limit: (visitor: string) => RateDecision;
}

/** The page shows `message` as is, so every one is written for the person, not a log. */
const fail = (status: number, message: string, headers?: Record<string, string>) =>
  Response.json({ ok: false, message }, { status, headers: { "cache-control": "no-store", ...headers } });

/** Only our own pages may call this: a cross-site form or script is refused before it costs a model call. */
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return request.headers.get("sec-fetch-site") !== "cross-site";
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
}

export async function handleIntake(request: Request, deps: IntakeDeps): Promise<Response> {
  if (!sameOrigin(request)) return fail(403, "This form only works on BillTrim itself.");
  if (!request.headers.get("content-type")?.includes("application/json")) return fail(415, "Send the description as JSON.");

  const raw = await request.text();
  if (raw.length > MAX_BODY) return fail(413, `Keep the description under ${MAX_DESCRIPTION.toLocaleString("en-US")} characters.`);
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return fail(400, "Send the description as JSON.");
  }
  const body = BodySchema.safeParse(json);
  if (!body.success) {
    return fail(400, `Write at least ${MIN_DESCRIPTION} characters and at most ${MAX_DESCRIPTION.toLocaleString("en-US")}.`);
  }

  if (!deps.generate) return fail(503, "Describing your usage is switched off here. Fill the form below instead.");

  const decision = deps.limit(visitorKey(request.headers));
  if (!decision.ok) {
    const message =
      decision.scope === "site"
        ? "BillTrim has used today's quota for reading descriptions. Fill the form below, or try again tomorrow."
        : `That's a lot of descriptions in a short time. Try again in ${Math.max(1, Math.ceil(decision.retryAfterSec / 60))} min, or fill the form below.`;
    return fail(429, message, { "retry-after": String(decision.retryAfterSec) });
  }

  const result = await runIntake(body.data.description, deps.generate, request.signal);
  if (result.ok) {
    return Response.json(
      { ok: true, workload: result.workload, assumed: result.assumed, questions: result.questions },
      { headers: { "cache-control": "no-store" } },
    );
  }
  switch (result.kind) {
    case "timeout":
      return fail(504, "The model took too long. Try a shorter description, or fill the form below.");
    case "upstream_busy":
      return fail(503, "The model is busy right now. Try again in a minute, or fill the form below.");
    case "invalid":
      return fail(422, "We couldn't turn that into form lines. Name the model you use and roughly how many requests a day, then try again.");
    default:
      return fail(502, "Something went wrong reading that. Fill the form below instead.");
  }
}
