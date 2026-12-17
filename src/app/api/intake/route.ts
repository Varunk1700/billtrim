import { geminiGenerate } from "@/lib/intake/gemini";
import { handleIntake } from "@/lib/intake/handler";
import { createRateLimiter } from "@/lib/intake/rate-limit";

/** Two model calls of 12 s each, plus slack. */
export const maxDuration = 30;

// 5 descriptions per visitor every 10 minutes; 300 a day for the whole site.
const limiter = createRateLimiter({ perVisitor: 5, windowMs: 10 * 60_000, perDay: 300 });

export async function POST(request: Request) {
  const apiKey = process.env.GEMINI_API_KEY;
  return handleIntake(request, {
    generate: apiKey ? geminiGenerate({ apiKey, model: process.env.GEMINI_MODEL || undefined }) : null,
    limit: (visitor) => limiter.take(visitor),
  });
}
