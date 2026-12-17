import { GenerateError, type ChatTurn, type Generate } from "./gemini";
import { buildIntakePrompt, buildIntakeUserMessage, buildRetryMessage, parseIntakeReply, type IntakeResult } from "./intake";

/** Per-call limit; two calls (the first and the one retry) must fit the route's budget. */
export const CALL_TIMEOUT_MS = 12_000;

export type RunIntakeResult = Extract<IntakeResult, { ok: true }> | { ok: false; kind: "invalid" | GenerateError["kind"]; errors: string[] };

/**
 * Asks the model once, checks the reply, and on a bad reply asks once more with the exact
 * errors. A second bad reply is given up on: the user fills the form by hand.
 */
export async function runIntake(description: string, generate: Generate, outer?: AbortSignal): Promise<RunIntakeResult> {
  const system = buildIntakePrompt();
  const turns: ChatTurn[] = [{ role: "user", text: buildIntakeUserMessage(description) }];

  for (let attempt = 0; attempt < 2; attempt++) {
    const timeout = AbortSignal.timeout(CALL_TIMEOUT_MS);
    const signal = outer ? AbortSignal.any([outer, timeout]) : timeout;
    let raw: string;
    try {
      raw = await generate(system, turns, signal);
    } catch (err) {
      if (err instanceof GenerateError) return { ok: false, kind: err.kind, errors: [err.message] };
      throw err;
    }
    const parsed = parseIntakeReply(raw);
    if (parsed.ok) return parsed;
    if (attempt === 1) return { ok: false, kind: "invalid", errors: parsed.errors };
    turns.push({ role: "model", text: raw }, { role: "user", text: buildRetryMessage(parsed.errors) });
  }
  // Unreachable: the loop returns on its second pass.
  return { ok: false, kind: "invalid", errors: [] };
}
