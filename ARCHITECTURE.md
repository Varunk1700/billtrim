# Architecture

## System diagram
_TODO: Mermaid diagram once the API routes exist._

## Data flow: plain-English input to final report

1. On `/plan` the user writes a description in "Describe your usage" (`ui/intake-box.tsx`), or skips it and fills the form.
2. The page posts it to `POST /api/intake` (`src/app/api/intake/route.ts`). The route checks the origin, the body and the rate limits, then calls Gemini with the system prompt built from the price table (`lib/intake/intake.ts`).
3. The reply is parsed against the workload schema; model ids must exist in the price table. A bad reply gets one retry that quotes the exact errors (`lib/intake/run.ts`).
4. The valid workload comes back with the fields the model guessed. The page writes it into the form draft, tags each guessed field "guess" and lists the model's follow-up questions. The user checks and edits; nothing is priced yet.
5. "Trim my bill" validates the draft, encodes it as a share code and opens `/r/<code>`, where the engine prices it on the server. The LLM never touches a price or a saving.

## Pages and flow

Three routes, one engine:

1. `/` (`src/app/page.tsx`, static). A 3D calculator made of CSS faces (`ui/intro.tsx`, `ui/landing.css`) spins in, types the example workload's real figures on its display (today's bill, minus the saving, the trimmed bill) and dives into the page. Then the pitch appears line by line on off-white grid paper (`ui/grid-field.tsx`), beside the example report rendered from the engine, followed by the five levers with what each took off the example.
2. `/plan` (`src/app/plan/page.tsx`, `ui/plan-flow.tsx`). The workload form, on the same grid paper. "Trim my bill" validates the draft, turns it into a share code and opens `/r/<code>`.
3. `/r/<code>` (`src/app/r/[code]/page.tsx`). The report: a dark dashboard rendered on the server from the code alone, with its own Open Graph and Twitter image (`opengraph-image.tsx`, `twitter-image.tsx`). A code that doesn't decode shows `not-found.tsx`.

### The intro

An inline script in `layout.tsx` sets `data-intro="play"` on `<html>` before first paint, on every full page load. Under reduced motion (on Windows this includes "Animation effects" turned off) it also sets `data-motion="calm"`: the calculator fades in, turns slowly and types its figures, without the spin or the dive. The scan's flip becomes a fade the same way, and the report's charts still draw in; everything else stops. `?motion=on` forces the full version for demos. The figures on the calculator come from `buildReport(EXAMPLE)`, so they are reproducible. The pitch text is painted under the overlay from the start, so the browser records it as the largest paint while the animation runs. The intro ends on the dive animation's own `finished` promise (with a 6 s backstop), or on Esc, a click or "Skip intro".

### Describe your usage

The box above the form sends the user's text to `POST /api/intake`. The handler (`lib/intake/handler.ts`) is plain `Request` to `Response`, so it is tested without the framework; the route file only wires in the Gemini client and the limiter. The text is fenced as data in the prompt, and the reply is never trusted: it goes through the same schema as the form, and a model id that isn't in our price table is an error, not a line. What comes back fills the form, replacing its lines, with an "Undo the fill" button that restores them. Each value the model had to guess carries a "guess" tag until the user edits that field. Without `GEMINI_API_KEY` the route answers 503 and the box says to use the form.

### Workload form

The form edits a draft (`src/lib/workload/draft.ts`) that keeps what the user typed as text, so a half-typed number survives a reload, and shows shares as percentages. `toWorkload` turns the draft into a `Workload` through the same zod schema the LLM intake and share codes use, and maps each schema error back to the field it belongs to with a plain-English message.

The draft is saved to `localStorage` on every change (`src/lib/workload/draft-store.ts`, key `billtrim:draft:v1`) and read with `useSyncExternalStore`. The server has no storage, so it renders the starting draft and the browser switches to the saved one after hydration. A saved draft that fails validation is ignored and the form starts fresh. If storage is full or blocked, the draft is kept in memory for the visit. Changes made in another tab show up here too.

Errors show once a field is left or after "Trim my bill", not while typing; pressing it with errors moves focus to the first bad field. Each valid line shows its current monthly cost as you type. "Edit workload" on a report writes that report's workload back into the draft (`draftFromWorkload`) and opens `/plan`.

### Share codes

A report URL holds the workload itself, so there is no database and nothing to look up (`src/lib/report/share.ts`). The code is `1.` (a format version) plus base64url of a JSON array with one tuple per line: label, provider index, model id, requests, input tokens, output tokens, task index, quality index, cached share, batchable share. Decoding checks the length (12,000 characters at most), the tuple shape and then the form's own `WorkloadSchema`, and returns `null` for anything else; line ids are rebuilt as `l1..ln`. The page is rendered per request inside `<Suspense>` and never cached by code. A code never holds an email, a name or prompt text.

### The scan

When "Trim my bill" is pressed with full motion, `plan-flow.tsx` stores `"<run id> <code>"` in `sessionStorage` (`bt-scan`, `ui/scan.ts`) before navigating. On the report, `dashboard/scan-gate.tsx` sees that its own code was just trimmed in this tab and plays `calc-sequence.tsx` over the dashboard: about 3.3 s on a desktop and 2 s on a phone, skippable with a button or Esc. The run id tells two trims of the same workload apart, because Next keeps a visited page alive with its state. The engine has already finished when it starts, and each status line says what that step really did. While it plays, `html[data-scanning]` holds the dashboard's own entrance animations, so the charts draw in after the calculator flips away. A shared link opened cold never plays it, and once skipped it stays off for the tab session.

## Results

`buildReport` (`src/lib/report/report.ts`) runs the engine and, for each line, `compareModels` (`src/lib/engine/compare.ts`). It also sets the verdict: `meterline` when the counted saving is $1,000 a month or more, `efficient` under $50, `worthwhile` between. Routing that no benchmark backs is never in these thresholds.

`compareModels` lists up to three models that meet the line's quality bar, from any provider, priced at list price for that line's traffic. A model is left out if its task score is too far below the current model's (the same check the downgrade uses). They are sorted by price, and the engine's pick is always in the table when the line changes model. Each row says why it is or isn't our pick. Prices in this table are list prices before caching, batch and the committed discount, so they can differ from the line's final cost.

The dashboard (`src/app/ui/dashboard/`) shows, in order:

1. **Overview.** The verdict, the annual saving with the monthly saving and percentage, today's bill and the trimmed bill on one scale, and how many lines change model.
2. **Workloads.** One row per line, biggest saving first: today's model and cost, the recommendation and cost, the saving and the one-sentence reason. Each opens to the quality bar, evidence and confidence, routing, trade-off, the levers that applied, the top three models that clear the bar (price, change against today, tier, evidence, trade-off) and the steps the downgrade took.
3. **Levers.** A waterfall from today's bill to the trimmed one in the order the engine applies the levers (rows with bars on phones), and a donut of each lever's share of the saving.
4. **Spend by model.** Monthly spend per model today and after.
5. **Savings we couldn't verify.** Routing savings no benchmark backs, outlined apart and left out of every total.
6. **Next step.** Over $1,000 a month: Meterline's committed capacity, with a contact link (a `.example` placeholder until booking exists). Under $50: says so plainly. In between: what the team can do itself.
7. **Method.** The lever order and links to `PRICING_SOURCES.md` and `MODEL_TIERS.md`.

The chart figures come from `src/lib/report/charts.ts`, which only rearranges what the engine returned (the waterfall and donut use the supported lever totals, so unverified routing can't enter them). Every chart is plain SVG or CSS drawn on the server; tooltips are CSS `:hover` / `:focus-within`, so the page needs no chart library.

The top bar copies the link, downloads the report as CSV or JSON, built in the browser on click so a page view never carries them (`src/lib/report/export.ts`; CSV cells that start with `=`, `+`, `-`, `@`, tab or CR are prefixed with an apostrophe so a spreadsheet can't run them) or opens the print dialog to save a PDF (print styles are light and open every row).

## Front end

Plain CSS (`src/app/globals.css` for tokens, header, form and the calculator sequence; `ui/landing.css`; `ui/dashboard/dashboard.css`), Instrument Sans and JetBrains Mono through `next/font`. Tailwind is loaded but the pages use their own classes. No WebGL or animation library: the 3D intro and every chart are CSS and SVG, which keeps the client bundle small.

Two grounds, one accent. The landing and form pages are off-white paper (`--paper` #f5f3ee) ruled with a 32 px grid of 1 px lines. `ui/grid-field.tsx` is the only script on that ground: on a fine pointer it moves a CSS mask that tints the lines near the cursor and fades in the cell under it (a pool of 14 cells animated with opacity only, one `requestAnimationFrame` per move, nothing on touch). The report is a dark dashboard (`--night` #0b0b0a) so it reads as a different place from the pitch. The accent is marigold (`--accent` #e8a02a, `--signal` #f0a830 on dark), always with dark ink on it; text in the accent colour on paper uses the darker `--accent-ink` #94600a for contrast. Green (`--go`) is reserved for savings, and each lever has its own colour, checked for colour-blind separation on the dark card surface.

## Cost engine

`src/lib/engine/cost.ts` is plain arithmetic over the price table (`src/lib/pricing/catalog.ts`), with no LLM involved. Each workload line goes through five levers in this order, which is the order the brief lists them:

1. **Downgrade, walking down one role at a time** (`src/lib/engine/downgrade.ts`). From the original model, try the next role down (flagship → mid → small). A model passes if it meets the line's quality tier and scores no more than 10 points below the **original** model on the benchmark for the line's task (see below). The cheapest passing model at that role is accepted, and the walk moves on to the next role; at the first role where nothing passes, it stops, so it never skips a role. The recommendation is the cheapest of the original and the accepted models. Untiered models are never suggested.
2. **Caching.** Charge the repeated prefix at the cache-read price, plus the cache-write price where the provider charges one.
3. **Batch.** Price the share of requests that can wait 24 hours at Batch API rates. Cache discounts stack with batch only where the provider's table says so.
4. **Routing.** Send the assumed share of **simple** requests to a small model and keep the rest on the line's model (the original or the downgrade target). Routing has its own check, separate from the downgrade's: the small model must meet the line's quality tier and score at most 10 points below the **original** model on a benchmark of those simple requests. The workload's task benchmark is not used, because it measures the hard requests too. Only routing backed by such scores is counted. Without them the routing is shown as "uncertain" with its potential saving, and is not added to the total (see "Routing evidence").
5. **Committed.** Take Meterline's 20% committed-use discount off what is left.

**No double counting.** Each lever's saving is the full cost with every earlier lever applied, minus the full cost with this lever added. The cost is recomputed from scratch at every step, so the savings add up exactly to current minus optimised. A test checks this across all six providers. A lever that would raise the cost (for example, caching at very low traffic, where almost every request is a cache write) is skipped and shows a saving of 0.

### Routing evidence

Downgrade and routing answer different questions. Downgrade: can a cheaper model take the **whole** workload? It is checked on the workload's task benchmark. Routing: can a small model take the **simple** requests? It needs evidence about those requests.

The simple requests, their assumed share and why:

| Task type | Simple requests | Assumed share | Why this share | Evidence for the simple requests |
|---|---|---|---|---|
| classification | single-label classification or field extraction into a fixed format | 40% | Mostly short requests with a fixed output, so the largest share; below half because ambiguous or borderline items need the stronger model | None. No classification benchmark covers these models |
| chat | short single-turn questions, FAQs and rephrasing | 30% | Chat mixes small talk and FAQs with harder questions; without seeing the traffic we assume under a third is simple | None |
| summarisation | short documents, well under the long-context range | 30% | Many summaries are of short texts, but long or technical documents are where models differ | None. AA-LCR measures long documents, the hard part |
| rag | single-fact lookups answered from one retrieved passage | 25% | Depends heavily on the questions; we assume a quarter are direct lookups | None. AA-LCR measures multi-part reasoning over long documents |
| code | boilerplate, small edits and code explanations | 15% | Kept small: code mistakes are costly and easy to miss, and simple-looking edits often need context from the whole repository | None. FrontierCode-AA measures full repository changes |
| agentic | single intent-classification or argument-extraction steps inside the workflow | 10% | The most conservative: an early mistake in a multi-step workflow carries through every later step | None. AutomationBench-AA measures whole multi-step tasks |

**What evidence exists (checked 16 Dec on Artificial Analysis).** The benchmarks run on the catalogue's current small models (Haiku 5.5, GPT-6 Luna, Gemini 3.5 Flash-Lite and the rest) are hard or multi-step: AutomationBench-AA, FrontierCode-AA, AA-LCR, HLE, GDPval and similar. None measures simple classification, extraction, short answers or single agentic steps. IFBench (instruction following) and τ²-Bench (tool use) come closest, but they are legacy evaluations with scores only for older models (Ministral 3, Magistral, Qwen3.5 9B), never for both a line's original model and its small model. Anthropic's own model guide also says to test a smaller model on your use case rather than assume it fits. So, today, no subset has a benchmark, and **no routing is counted**. Each line shows the small model, the assumed share and the potential saving, marked uncertain, as something to test.

**No "moderate requests to the mid model" tier.** If the mid model passes the workload's benchmark, the downgrade already moves every request to it. If it fails, nothing shows it can handle a "moderate" subset, and no benchmark separates moderate from complex requests. So routing has two parts only: simple requests to the small model, the rest on the line's model.

**When evidence arrives.** Add the benchmark to a subset in `src/lib/engine/routing.ts` (`SIMPLE_SUBSETS`) and the scores to `SUBSET_SCORES`. Routing then counts wherever the small model is within 10 points of the original; a missing score stays uncertain and uncounted.

### Routing decision

Every line carries a `routingDecision` for the results page: the outcome (`routed`; `unverified`; or why not: subset score too low, already on a small model, no other small model, quality bar not met, not cheaper), the simple-request subset with its share and reason, which model handles the simple requests and which the rest, the subset evidence (the check), the small model's whole-workload score (context only), a confidence label, whether it is counted, and a plain note. Uncertain routing also carries `uncertainBecause` (which evidence is missing) and `potential`: who would handle what, the routing lever's saving if it were counted, and `optimisedMonthlyReduction`, how much lower the optimised cost would be after the committed discount. For example: "Routing not counted: no benchmark measures Claude Haiku 5.5 on single intent-classification or argument-extraction steps inside the workflow. Its AutomationBench-AA score (35.4% vs 76.4%) covers whole agentic tasks, so it doesn't settle the simple ones either way. If it holds, sending an estimated 10% of requests (single intent-classification or argument-extraction steps inside the workflow; our assumption, not measured from your traffic) to Claude Haiku 5.5 and keeping the rest on Claude Sonnet 5.5 would lower your monthly cost by about $68.40. This is not in your savings total; test it on your own requests first."

That $68.40 is the $85.50 the routing lever would save, less the 20% committed discount that follows it, so it adds to the headline without overlap.

Routed requests are taken off the line's model: with a 10% share, 90% of requests are priced on the line's model and 10% on the small model, each with its own cache and Batch streams. The share is always below 1, so no request is counted twice and the cost can't go negative.

### Results page: supported vs unverified savings

Decided 16 Dec: transparency over a bigger number. The results page shows two separate blocks and never adds them together.

1. **Estimated savings (the headline).** `optimisedMonthly`, `monthlySaving`, `annualSaving` and the per-lever breakdown `leverTotals`. Only supported savings: downgrades (including ones marked uncertain, which the overall index tier backs), caching, Batch, benchmark-backed routing and the committed discount. The lever breakdown adds up exactly to the headline saving.
2. **Additional savings we could not verify.** `unverified.monthly` and `unverified.annual`, listed per line in `unverified.lines`: which model would take the simple requests and which would keep the rest, the assumed share (marked "our assumption, not measured from your traffic"), what evidence is missing, and the amount. Labelled as unverified, shown smaller than the headline, and with the advice to test on the team's own requests.

When real simple-request evidence is added (`SIMPLE_SUBSETS` and `SUBSET_SCORES` in `routing.ts`), a routing that passes moves from block 2 to block 1 on its own: its saving joins the routing lever and the headline drops by exactly the amount block 2 showed.

### Downgrade evidence

Every line's result carries a `downgrade` record so the results page can show it: the current and recommended model with their roles and quality tiers, the outcome (`switch`, or why the model was kept: already small, no model at the next role, quality bar not met, task score too low, or nothing cheaper), every role the walk looked at with its result and a one-sentence note, the task benchmark with both scores, a confidence label and a plain trade-off.

| Task type | Benchmark (Artificial Analysis) |
|---|---|
| code | FrontierCode-AA 2.0 |
| agentic | AutomationBench-AA |
| rag, summarisation | AA-LCR (long-document reasoning) |
| chat, classification | none: no independent benchmark covers them for these models |

The scores live in `src/lib/pricing/benchmarks.ts` and the "Task evidence" table in MODEL_TIERS.md; a test fails if the two disagree. When the task has no benchmark, or either model has no score, the check passes but the result is labelled **uncertain** (also when an earlier accepted step was unverified), and the trade-off says what it relies on instead (the overall index, or the target's quality tier). Uncertainty is shown, never priced in: the saving is the same arithmetic either way.

### Assumptions

| Assumption | Value | Why |
|---|---|---|
| Current setup | List price, no batch, and no opt-in caching | We don't know what the team already does. This is the honest baseline for "what you could save" |
| Automatic caching | OpenAI, Google (implicit) and DeepSeek already cache, so their current cost includes cache discounts and caching saves 0. Anthropic, Mistral and Together are opt-in | Not claiming savings the team already gets. Mistral and Together still need confirming |
| Cache writes | One write per cache lifetime with steady traffic: 5 minutes (30 for OpenAI), so at most 8,640 writes a month (1,440 for OpenAI) per stream. One shared prefix per line. The standard and Batch streams, and a routed model, each keep their own cache | Conservative. Bursty traffic would need more writes, and Batch jobs run hours away from live traffic, so they can't count on its cache |
| Opt-in caching per stream | Where caching is opt-in, it is only used on a stream where it lowers the cost | A small routed stream can be nearly all cache writes; a team would leave caching off there |
| Routing split | classification 40%, chat 30%, summarisation 30%, RAG 25%, code 15%, agentic 10% of requests are simple (reasons under "Routing evidence") | Our estimate, not measured data. Every routing note says so |
| Routing counted only with subset evidence | Decided 16 Dec. Routing is counted only when a benchmark of the simple requests puts the small model within 10 points of the original. Otherwise it is "uncertain": its potential saving is reported apart, as an additional unverified saving, never in the headline | The share is already a guess; an unverified model on top would be two guesses presented as a saving. A downgrade marked uncertain is still counted, because the overall index tier backs the whole-workload switch |
| Downgrade walk | One role at a time, each checked against the original model; stop at the first role where nothing passes | Decided on 15 Dec. A line only reaches the small model if the mid model also passed, and comparing with the original stops small drops from adding up |
| Task fit limit | At most 10 points below the current model on the task's benchmark | My judgment, one constant. Details in MODEL_TIERS.md |
| Long context | Long-context rates apply to the whole request once input passes the provider's limit | OpenAI states this for GPT-6.3 Astra. We assume it for the rest |
| Future prices | Gemini 3.8 Flash's 2027 price and Gemini 4's 2027 cache-write charge | Annual savings look forward |
| Downgrade scope | Same provider only | No migration to another API. A cross-provider comparison belongs on the results page |

## Why this stack
_TODO: Next.js + TypeScript, Supabase, Resend, Vercel._

## Keeping LLM cost and latency bounded

The only LLM call is the intake, and it is optional: the form works without it.

- **One small model.** Gemini 3.5 Flash-Lite by default (`GEMINI_MODEL` overrides it), JSON output mode, temperature 0.2, at most 4,096 output tokens.
- **Bounded input.** 20 to 4,000 characters; the raw body is capped at 10 KB before parsing.
- **Bounded calls.** At most two calls per description: the first and one retry with the errors. Each has a 12 s timeout, and the route's `maxDuration` is 30 s. The browser gives up at 32 s.
- **Rate limits.** 5 descriptions per visitor every 10 minutes, and 300 a day for the whole site, which caps the daily spend. Over either limit the route answers 429 with `Retry-After` and a message saying when to try again. The counts are kept in memory per server instance, which is enough for one small deployment; a shared store would be needed to enforce them exactly across many instances.
- **Same origin only.** Requests from another site's page are refused before any model call.
- **No storage.** The description is not saved; only the resulting workload goes into the share code.

## Handling 10,000 reports a day
_TODO_
