/**
 * The one place that talks to Gemini. Plain fetch against the REST API, so there is no
 * SDK to keep up to date. The key is read on the server only and never sent to the page.
 */

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

export interface ChatTurn {
  role: "user" | "model";
  text: string;
}

/** Why a call failed, in terms the route can turn into a status code. */
export type GenerateErrorKind = "timeout" | "upstream_busy" | "upstream_error" | "empty";

export class GenerateError extends Error {
  constructor(
    readonly kind: GenerateErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "GenerateError";
  }
}

/** Sends the conversation, returns the reply text. Swapped for a fake in tests. */
export type Generate = (system: string, turns: ChatTurn[], signal: AbortSignal) => Promise<string>;

interface GeminiOptions {
  apiKey: string;
  model?: string;
  fetchImpl?: typeof fetch;
}

interface GeminiReply {
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
}

export function geminiGenerate({ apiKey, model = DEFAULT_GEMINI_MODEL, fetchImpl = fetch }: GeminiOptions): Generate {
  return async (system, turns, signal) => {
    let res: Response;
    try {
      res = await fetchImpl(`${ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        // Key in a header, not the URL, so it never lands in a request log.
        headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: turns.map((t) => ({ role: t.role, parts: [{ text: t.text }] })),
          generationConfig: { responseMimeType: "application/json", temperature: 0.2, maxOutputTokens: 4096 },
        }),
        signal,
      });
    } catch (err) {
      if (signal.aborted) throw new GenerateError("timeout", "The model took too long to answer.");
      throw new GenerateError("upstream_error", err instanceof Error ? err.message : "Network error");
    }
    if (res.status === 429 || res.status === 503) throw new GenerateError("upstream_busy", `Gemini returned ${res.status}`);
    if (!res.ok) throw new GenerateError("upstream_error", `Gemini returned ${res.status}`);

    const body = (await res.json().catch(() => null)) as GeminiReply | null;
    const text = body?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    if (!text.trim()) throw new GenerateError("empty", "The model returned no text.");
    return text;
  };
}
