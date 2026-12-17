import { z } from "zod";
import { PROVIDERS, QUALITY_REQUIREMENTS, TASK_TYPES, WorkloadSchema, type Workload } from "../workload/schema";

/**
 * A report's public URL holds its workload, not a database key: /r/<code>. The code is the
 * workload's lines as compact JSON, base64url-encoded, so a link works without a backend
 * and can never carry an email or company name (the workload has neither). The server
 * decodes it, validates it with the same schema as the form, and runs the engine.
 *
 * Format version 1: "1" + "." + base64url(JSON of [label, provider, modelId, requests,
 * input tokens, output tokens, task, quality, prefix share, batch share][]). Provider, task
 * and quality are stored as their index in the schema's lists, so the order of those lists
 * must only ever be appended to.
 */

const VERSION = "1";
/** Twenty lines with long labels stay well under this; anything longer is not ours. */
export const MAX_CODE_LENGTH = 12000;

const Tuple = z.tuple([
  z.string().max(80),
  z.number().int().min(0).max(PROVIDERS.length - 1),
  z.string().min(1).max(200),
  z.number(),
  z.number(),
  z.number(),
  z.number().int().min(0).max(TASK_TYPES.length - 1),
  z.number().int().min(0).max(QUALITY_REQUIREMENTS.length - 1),
  z.number(),
  z.number(),
]);
const Payload = z.array(Tuple).min(1).max(20);

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(code: string): string | null {
  if (!/^[A-Za-z0-9_-]*$/.test(code)) return null;
  try {
    const bin = atob(code.replace(/-/g, "+").replace(/_/g, "/"));
    return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
}

export function encodeWorkload(workload: Workload): string {
  const rows = workload.lines.map((l) => [
    l.label,
    PROVIDERS.indexOf(l.provider),
    l.modelId,
    l.requestsPerMonth,
    l.avgInputTokens,
    l.avgOutputTokens,
    TASK_TYPES.indexOf(l.taskType),
    QUALITY_REQUIREMENTS.indexOf(l.quality),
    l.cachedPrefixShare,
    l.batchableShare,
  ]);
  return `${VERSION}.${toBase64Url(JSON.stringify(rows))}`;
}

/** The workload in a share code, or null if the code is malformed, too long, or fails the schema. */
export function decodeWorkload(code: string): Workload | null {
  if (code.length > MAX_CODE_LENGTH) return null;
  const [version, body, ...rest] = code.split(".");
  if (version !== VERSION || body === undefined || rest.length > 0) return null;
  const json = fromBase64Url(body);
  if (json === null) return null;
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return null;
  }
  const rows = Payload.safeParse(data);
  if (!rows.success) return null;
  const workload = WorkloadSchema.safeParse({
    lines: rows.data.map(([label, provider, modelId, requests, input, output, task, quality, prefix, batch], i) => ({
      id: `l${i + 1}`,
      label,
      provider: PROVIDERS[provider],
      modelId,
      requestsPerMonth: requests,
      avgInputTokens: input,
      avgOutputTokens: output,
      taskType: TASK_TYPES[task],
      quality: QUALITY_REQUIREMENTS[quality],
      cachedPrefixShare: prefix,
      batchableShare: batch,
    })),
  });
  return workload.success ? workload.data : null;
}
