# BillTrim

A free tool that shows engineering teams how much they could save on their LLM API bill, by switching models, caching, batching and routing.

_Work in progress: Credex Round 1 assignment (fictional client: Meterline)._

## Quick start

```bash
npm install
npm run dev      # http://localhost:3000
npm test         # all tests
npm run test:qa  # only the independent QA suite (src/qa)
npm run lint && npm run typecheck
```

## Using it
Add one line per model you call: provider, model, requests a month, average input and output tokens, task type, how much quality you need, how much of each prompt repeats, and how much traffic can wait 24 hours. The form saves itself in your browser as you type, so a reload keeps your work; "Start over" clears it. Once every line is valid, a quick estimate appears under the form.

## Live URL
_TODO_

## Screenshots and demo
_TODO_

## Environment variables

Copy `.env.example` to `.env.local` and fill in what you need. The app runs without any of them.

| Variable | Used for | Without it |
|---|---|---|
| `GEMINI_API_KEY` | "Describe your usage" on `/plan` (Google AI Studio key, server only) | The box says to use the form instead |
| `GEMINI_MODEL` | Overrides the intake model | `gemini-3.5-flash-lite` |
| `NEXT_PUBLIC_SITE_URL` | Absolute share links and OG image URLs | The Vercel production domain, else `http://localhost:3000` |

## Decisions
1. **Together AI instead of Groq for open-weight models.** Neither publishes a per-token Llama price, so I used the host with public prices for three tiers (Kimi K3.1 Pro, GLM-5.3, Qwen3.5 9B). See MODEL_TIERS.md.
2. **Quality tiers from benchmarks, not model names.** Tiers come from Artificial Analysis Intelligence Index bands, because names mislead (DeepSeek V4 Pro scores below the cheaper Flash).
3. **Downgrade one role at a time, checked against the original model.** Each step must meet the quality tier and lose at most 10 points on the task's benchmark versus the model the team uses today, so small drops can't add up. Missing scores are labelled uncertain.
4. **Unverified routing kept out of the headline.** No benchmark measures small models on simple requests, so routing savings are shown separately as "additional unverified savings" instead of inflating the total.
5. **Cautious cache maths.** Each stream (standard, Batch, routed) keeps its own cache and pays its own writes, which can understate savings but never overstates them.
