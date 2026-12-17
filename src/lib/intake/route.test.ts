import { describe, expect, it, vi } from "vitest";
import { GenerateError, geminiGenerate, type Generate } from "./gemini";
import { handleIntake, type IntakeDeps } from "./handler";
import { createRateLimiter, visitorKey } from "./rate-limit";
import { runIntake } from "./run";

// Every model reply here is written by hand; no API is called.
const goodReply = JSON.stringify({
  lines: [
    {
      label: "Support bot",
      provider: "openai",
      modelId: "gpt-6.3-astra",
      requestsPerMonth: 30000,
      avgInputTokens: 2000,
      avgOutputTokens: 300,
      taskType: "chat",
      quality: "good_enough",
      cachedPrefixShare: 0.6,
      batchableShare: 0,
      assumed: ["avgOutputTokens"],
    },
  ],
  questions: [],
});
const badReply = JSON.stringify({ lines: [], questions: [] });
const DESCRIPTION = "A support bot on GPT-6.3 Astra, about 1,000 chats a day with a 2k token prompt.";

const scripted = (...replies: (string | Error)[]): Generate & { calls: number } => {
  const fn = Object.assign(
    async () => {
      const next = replies[fn.calls++];
      if (next instanceof Error) throw next;
      return next;
    },
    { calls: 0 },
  );
  return fn;
};

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("https://billtrim.test/api/intake", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://billtrim.test", "x-forwarded-for": "1.2.3.4", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const deps = (generate: Generate | null, ok = true): IntakeDeps => ({
  generate,
  limit: () => (ok ? { ok: true } : { ok: false, scope: "visitor", retryAfterSec: 120 }),
});

describe("runIntake", () => {
  it("returns the workload when the first reply is valid", async () => {
    const gen = scripted(goodReply);
    const r = await runIntake(DESCRIPTION, gen);
    expect(r.ok).toBe(true);
    expect(gen.calls).toBe(1);
  });

  it("retries once with the errors, then succeeds", async () => {
    const seen: string[] = [];
    let n = 0;
    const gen: Generate = async (_s, turns) => {
      seen.push(turns.at(-1)!.text);
      return n++ === 0 ? badReply : goodReply;
    };
    const r = await runIntake(DESCRIPTION, gen);
    expect(r.ok).toBe(true);
    expect(seen[1]).toContain("Your JSON was rejected");
  });

  it("gives up after the second bad reply", async () => {
    const gen = scripted(badReply, badReply, goodReply);
    const r = await runIntake(DESCRIPTION, gen);
    expect(r).toMatchObject({ ok: false, kind: "invalid" });
    expect(gen.calls).toBe(2);
  });

  it("passes a timeout through without retrying", async () => {
    const gen = scripted(new GenerateError("timeout", "slow"));
    expect(await runIntake(DESCRIPTION, gen)).toMatchObject({ ok: false, kind: "timeout" });
    expect(gen.calls).toBe(1);
  });
});

describe("handleIntake", () => {
  it("answers a valid description with form lines", async () => {
    const res = await handleIntake(post({ description: DESCRIPTION }), deps(scripted(goodReply)));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.workload.lines[0].modelId).toBe("gpt-6.3-astra");
    expect(body.assumed["line-1"]).toEqual(["avgOutputTokens"]);
  });

  it("refuses another site's page before calling the model", async () => {
    const gen = scripted(goodReply);
    const res = await handleIntake(post({ description: DESCRIPTION }, { origin: "https://evil.example" }), deps(gen));
    expect(res.status).toBe(403);
    expect(gen.calls).toBe(0);
  });

  it("checks the body: JSON only, length limits", async () => {
    const d = deps(scripted(goodReply));
    expect((await handleIntake(post({ description: DESCRIPTION }, { "content-type": "text/plain" }), d)).status).toBe(415);
    expect((await handleIntake(post("{not json"), d)).status).toBe(400);
    expect((await handleIntake(post({ description: "too short" }), d)).status).toBe(400);
    expect((await handleIntake(post({ description: "x".repeat(4001) }), d)).status).toBe(400);
    expect((await handleIntake(post({ description: "x".repeat(20_000) }), d)).status).toBe(413);
  });

  it("says the box is off when no key is set", async () => {
    const res = await handleIntake(post({ description: DESCRIPTION }), deps(null));
    expect(res.status).toBe(503);
  });

  it("returns 429 with Retry-After when the visitor is over the limit", async () => {
    const gen = scripted(goodReply);
    const res = await handleIntake(post({ description: DESCRIPTION }), deps(gen, false));
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("120");
    expect((await res.json()).message).toContain("2 min");
    expect(gen.calls).toBe(0);
  });

  it("maps model failures to plain messages", async () => {
    const timeout = await handleIntake(post({ description: DESCRIPTION }), deps(scripted(new GenerateError("timeout", "x"))));
    expect(timeout.status).toBe(504);
    const invalid = await handleIntake(post({ description: DESCRIPTION }), deps(scripted(badReply, badReply)));
    expect(invalid.status).toBe(422);
    const body = await invalid.json();
    expect(body).toEqual({ ok: false, message: expect.stringContaining("Name the model") });
  });
});

describe("rate limiter", () => {
  it("allows a few calls per visitor, then says when to come back", () => {
    let t = 0;
    const lim = createRateLimiter({ perVisitor: 2, windowMs: 60_000, perDay: 100, now: () => t });
    expect(lim.take("a").ok).toBe(true);
    t = 10_000;
    expect(lim.take("a").ok).toBe(true);
    expect(lim.take("a")).toEqual({ ok: false, scope: "visitor", retryAfterSec: 50 });
    expect(lim.take("b").ok).toBe(true);
    t = 60_000;
    expect(lim.take("a").ok).toBe(true);
  });

  it("caps the whole site per day and resets at midnight UTC", () => {
    let t = 0;
    const lim = createRateLimiter({ perVisitor: 10, windowMs: 1000, perDay: 2, now: () => t });
    lim.take("a");
    lim.take("b");
    expect(lim.take("c")).toMatchObject({ ok: false, scope: "site" });
    t = 86_400_000;
    expect(lim.take("c").ok).toBe(true);
  });

  it("reads the client address from the first forwarded hop", () => {
    expect(visitorKey(new Headers({ "x-forwarded-for": "9.9.9.9, 10.0.0.1" }))).toBe("9.9.9.9");
    expect(visitorKey(new Headers())).toBe("unknown");
  });
});

describe("geminiGenerate", () => {
  const signal = new AbortController().signal;

  it("sends the key in a header and reads the reply text", async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({ candidates: [{ content: { parts: [{ text: '{"lines":' }, { text: "[]}" }] } }] }),
    );
    const gen = geminiGenerate({ apiKey: "test-key", model: "m", fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(await gen("sys", [{ role: "user", text: "hi" }], signal)).toBe('{"lines":[]}');
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).not.toContain("test-key");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("test-key");
    expect(JSON.parse(init.body as string).generationConfig.responseMimeType).toBe("application/json");
  });

  it("turns a 429 into a busy error and an empty reply into an error", async () => {
    const busy = geminiGenerate({ apiKey: "k", fetchImpl: (async () => new Response("", { status: 429 })) as typeof fetch });
    await expect(busy("s", [], signal)).rejects.toMatchObject({ kind: "upstream_busy" });
    const empty = geminiGenerate({ apiKey: "k", fetchImpl: (async () => Response.json({ candidates: [] })) as typeof fetch });
    await expect(empty("s", [], signal)).rejects.toMatchObject({ kind: "empty" });
  });
});
