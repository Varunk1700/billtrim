# Model quality tiers

Each model gets two labels:

- **Role** (flagship / mid / small): where the model sits in its provider's own lineup, from the provider's naming (Opus / Sonnet / Haiku, Pro / Flash / Flash-Lite, mini / nano, Large / Small / Ministral). Every model in PRICING_SOURCES.md has one.
- **Quality tier** (frontier / good_enough / cheapest): matches the form's quality question ("must stay frontier / good enough / cheapest that works").

## How the cost engine uses them

The downgrade **walks down the lineup one role at a time** (code: `src/lib/engine/downgrade.ts`):

1. Start from the line's original model and look at the next role down (flagship → mid, mid → small). A small model has nowhere to go.
2. A model at that role **passes** if it is in the quality tier the line asks for (or higher) and it is fit for the line's **task**: on the task's benchmark in the "Task evidence" table below, it may score at most **10 points** below the **original** model. Always the original, never the previous step, so two small drops can't add up to a big one.
3. If several models at that role pass, the cheapest for the line's token mix at list price is accepted. Ties go to the model with task evidence, then the higher index score.
4. If a model was accepted, move one more role down and repeat. If nothing passes, **stop**: the walk never skips a role.
5. The recommendation is the cheapest of the original and the accepted models. If nothing was accepted, or nothing accepted is cheaper, the line keeps its model.
6. If a task score is missing, or the task has no benchmark (chat, classification), the check doesn't fail, but the result is labelled **uncertain**. It is "supported" only if every accepted step on the way to the recommendation was backed by scores for both models. The saving is the same either way.

Routing (sending the simple share of requests to the provider's small model) is a separate lever with its own check: the small model must meet the line's quality tier and score at most 10 points below the **original** model on a benchmark of those simple requests, not the workload's task benchmark. No such benchmark covers the current small models yet, so routing is shown as uncertain and not counted (ARCHITECTURE.md, "Routing evidence").

Quality tiers come from one independent source where possible: the **Artificial Analysis Intelligence Index** (v5.0.2, https://artificialanalysis.ai/leaderboards/models, checked 2026-12-15). The bands are:

| Quality tier | Rule | Why |
|---|---|---|
| frontier | Index 55 or higher | Within 10 points of the best model on the board (Claude Fable 5.2, 65) |
| good_enough | Index 25 to 54 | Clearly below frontier, but scores on the hard agentic tasks the index measures |
| cheapest | Index below 25, or a small model with no index score | Fine for simple, well-defined tasks (classification, extraction, short summaries) |

Models without an index score are placed using the vendor's published benchmarks. Their rows say so.

## All tiered models

| Provider | Model | Role | AA index (setting) | Quality tier | Evidence |
|---|---|---|---|---|---|
| OpenAI | gpt-6.3-astra | flagship | 64 (max) | frontier | AA leaderboard |
| OpenAI | gpt-6.2-sol | mid | 57 (max) | frontier | AA leaderboard |
| OpenAI | gpt-6.1-terra | mid | 51 (max) | good_enough | AA leaderboard |
| OpenAI | gpt-6-luna | small | 28 (max) | good_enough | AA leaderboard |
| Anthropic | claude-fable-5-2 | flagship | 65 (max) | frontier | AA leaderboard |
| Anthropic | claude-opus-5-5 | flagship | 59 (max) | frontier | AA leaderboard |
| Anthropic | claude-sonnet-5-5 | mid | 55 (max) | frontier | AA leaderboard |
| Anthropic | claude-haiku-5-5 | small | 37 (max) | good_enough | AA leaderboard |
| Google | gemini-4-carbon | flagship | 60 (high) | frontier | AA leaderboard. Google calls it "our next frontier model" |
| Google | gemini-4-neon | flagship | 62 (xhigh) | frontier | AA leaderboard |
| Google | gemini-4-hydrogen | mid | 54 (xhigh) | good_enough | AA leaderboard |
| Google | gemini-3.8-flash | mid | not scored | good_enough | Vendor model card: HLE-Verified 54.9% vs GPT-5.6 Sol 54.5%, DeepSWE v1.1 73.7% vs 72.7%. Google lists it as its "previous-generation Flash model" |
| Google | gemini-3.5-flash-lite | small | 12 | cheapest | AA leaderboard |
| Mistral | mistral-large-4 | flagship | 26 (high) | good_enough | AA leaderboard. Mistral calls it "our most capable model" |
| Mistral | mistral-small-4 | mid | 4 (reasoning) | cheapest | AA leaderboard |
| Mistral | ministral-3-8b | small | not scored | cheapest | Vendor model card: GPQA Diamond 0.668 vs Qwen3-VL-8B-Thinking 0.671, MMLU 0.761 vs 0.760, i.e. a typical 8B model |
| DeepSeek | deepseek-flash (V4.1-Flash-1214) | mid and small | 41 (max) | good_enough | AA leaderboard (listed as "DeepSeek V4.1 Flash 1214") |
| DeepSeek | deepseek-v4-pro (V4-Pro-0813) | flagship | 23 (max) | cheapest | AA leaderboard |
| Together | moonshotai/Kimi-K3.1-Pro | flagship | 47 | good_enough | AA leaderboard, see below |
| Together | zai-org/GLM-5.3 | mid | not scored | good_enough | Vendor benchmarks, see below |
| Together | Qwen/Qwen3.5-9B | small | not scored | cheapest | Vendor benchmarks, see below |

Vendor sources, all checked 2026-12-15:
- Gemini 3.8 Flash model card: https://deepmind.google/models/model-cards/gemini-3-8-flash/
- Ministral 3 8B model card: https://huggingface.co/mistralai/Ministral-3-8B-Instruct-2512
- Gemini 4 positioning: https://deepmind.google/models/gemini/
- Mistral Large 4 positioning: https://docs.mistral.ai/models/mistral-large-4-0

## Task evidence

The overall index is not enough to judge a downgrade, so each task type is checked on one independent benchmark from Artificial Analysis (checked 2026-12-15). Scores are percentages, at the same reasoning setting as the model's index score. "-" means Artificial Analysis has not published that score.

| Task type | Benchmark | What it measures |
|---|---|---|
| code | FrontierCode-AA 2.0 (https://artificialanalysis.ai/evaluations/frontiercode-2-0) | Agentic software engineering in open-source repositories |
| agentic | AutomationBench-AA (https://artificialanalysis.ai/evaluations/automationbench-aa) | Agentic task completion across simulated SaaS apps |
| rag, summarisation | AA-LCR (https://artificialanalysis.ai/evaluations/artificial-analysis-long-context-reasoning) | Reasoning over long documents |
| chat, classification | none | No independent benchmark covers these tasks for these models, so a switch on these lines is always labelled uncertain |

| Provider | Model | Setting | FrontierCode-AA 2.0 | AutomationBench-AA | AA-LCR |
|---|---|---|---|---|---|
| OpenAI | gpt-6.3-astra | max | 48.4 | 76.2 | - |
| OpenAI | gpt-6.2-sol | max | 44.4 | 71.3 | - |
| OpenAI | gpt-6.1-terra | max | 42.1 | 60.2 | 82.7 |
| OpenAI | gpt-6-luna | max | 25.2 | 53.2 | 83.3 |
| Anthropic | claude-fable-5-2 | max | 48.8 | 76.4 | 83.3 |
| Anthropic | claude-opus-5-5 | max | 46.9 | 69.5 | 84.7 |
| Anthropic | claude-sonnet-5-5 | max | 41.9 | 71.8 | 82.7 |
| Anthropic | claude-haiku-5-5 | max | 34.9 | 35.4 | 82.7 |
| Google | gemini-4-carbon | high | 40.6 | 77.8 | - |
| Google | gemini-4-neon | xhigh | 44.4 | 79.3 | - |
| Google | gemini-4-hydrogen | xhigh | 39.0 | 76.1 | - |
| Google | gemini-3.8-flash | not tested | - | - | - |
| Google | gemini-3.5-flash-lite | default | 6.0 | 25.0 | 76.0 |
| Mistral | mistral-large-4 | high | 15.0 | 57.8 | - |
| Mistral | mistral-small-4 | reasoning | 0.0 | 1.0 | 49.7 |
| Mistral | ministral-3-8b | default | - | 0.5 | 25.7 |
| DeepSeek | deepseek-v4-pro | max | 17.1 | 56.7 | 80.3 |
| DeepSeek | deepseek-flash | max | 28.4 | 73.4 | - |
| Together | moonshotai/Kimi-K3.1-Pro | default | 25.5 | 73.3 | 86.3 |
| Together | zai-org/GLM-5.3 | not tested | - | - | - |
| Together | Qwen/Qwen3.5-9B | reasoning | - | 1.0 | 70.0 |

What this changes in practice:
- **Fable 5.2 on a "good enough" line ends somewhere different for each task.** RAG: Sonnet 5.5 passes (82.7 vs 83.3 on AA-LCR), then Haiku 5.5 passes (82.7), so Haiku. Code: Sonnet passes (41.9 vs 48.8), but Haiku is 13.9 below Fable (34.9), so it stops at Sonnet, even though Haiku is only 7.0 below Sonnet. Agentic: Haiku scores 35.4 vs 76.4, so Sonnet.
- **GPT-6.3 Astra on a "good enough" agentic line goes to Sol, not Terra.** Terra is cheaper and in the right tier, but drops 16 points on AutomationBench-AA. Sol drops 4.9. Luna then fails (23 points down), so the walk stops at Sol.
- **Kimi K3.1 Pro to GLM-5.3 is always uncertain.** GLM-5.3 has no Artificial Analysis scores, so the switch relies on Z.ai's and Moonshot's own tables.

## Together AI (hosted open-weight)

| Role | Model (API string) | Price in / out per 1M | Weights and licence | Evidence |
|---|---|---|---|---|
| Flagship | moonshotai/Kimi-K3.1-Pro | $2.00 / $10.00 | Open weights, Kimi K3.1 Pro License. 2.8T total / 104B active (MoE) | Highest-ranked open-weight model on Artificial Analysis (index 47). Model card: GPQA Diamond 94.2 (Claude Opus 5.5: 93.9), HLE-Full 51.1, Terminal-Bench 4.0 65.7, DeepSWE v1.1 75.5 |
| Mid | zai-org/GLM-5.3 | $1.26 / $3.96 | Open weights, GLM-5.3 licence. 753B params (MoE) | On the Kimi K3.1 Pro card, same harness: GPQA Diamond 91.7, HLE-Full 43.0 (text only), Terminal-Bench 4.0 41.8, DeepSWE 66.9, all below K3.1 Pro. The GLM-5.3 card shows it close to Kimi K3 on agentic coding (Terminal Bench 2.1 88.2 vs 88.3; DeepSWE 66.9 vs 67.5) |
| Small | Qwen/Qwen3.5-9B | $0.17 / $0.25 | Open weights, Apache-2.0. 9B params | Model card: MMLU-Pro 82.5, GPQA Diamond 81.7, IFEval 91.5, TAU2-Bench 79.1, level with gpt-oss-120b (80.8 / 80.1 / 88.9) on knowledge and instruction following. Weaker at code: LiveCodeBench v6 65.6 vs 82.7 for gpt-oss-120b |

Sources, all checked 2026-12-15:
- https://artificialanalysis.ai/models/open-source
- https://huggingface.co/moonshotai/Kimi-K3.1-Pro
- https://huggingface.co/zai-org/GLM-5.3
- https://huggingface.co/Qwen/Qwen3.5-9B

## Where I used judgment

- **The band edges are my choice.** 55 means "within 10 points of the top model". 25 has no natural gap behind it: Mistral Large 4 (26) and DeepSeek V4 Pro (23) sit either side of it. Moving the edges changes which downgrades the tool suggests, so the bands live in one place in code.
- **Tiers use one general index; task fit uses one benchmark per task.** The AA index leans towards hard reasoning and agentic work, so the tier alone can't say whether a model is good at, say, long documents. Each task type gets one benchmark instead, picked because it covers most of these models. Chat and classification have no such benchmark, so those switches are always labelled uncertain rather than given a made-up score.
- **The 10-point task limit is my choice.** It lets through small, typical generation gaps (Fable 5.2 to Sonnet 5.5 loses 6.9 points on code) and blocks large ones (Sonnet 5.5 to Haiku 5.5 loses 36.4 on agentic work). It is one constant in `src/lib/pricing/benchmarks.ts`. Points, not percentages, because several small models score near zero, where a ratio means nothing.
- **Missing scores don't block a switch.** Blocking would quietly remove savings that may well be real. Instead the switch is labelled uncertain and the report names the missing score. The saving itself is never scaled down for uncertainty.
- **Down one role at a time, checking each.** A line can reach the small model, but only if the mid model passed first. If no mid model passes, the line keeps its flagship even when the small model would pass on its own: a missing middle step is a sign the workload needs more than the small model offers.
- **Roles for models outside the original three per provider come from their names.** gpt-6.1-terra sits between Sol and Luna in price and score; I put it in mid, next to Sol (51 vs 57), not small (Luna, 28). Opus 5.5 and Gemini 4 Neon are flagship. Older models follow their family: no suffix is flagship, mini / nano / Haiku / Flash-Lite / Ministral are small, Sonnet / Flash / Medium / Magistral Small are mid.
- **Dominated models stay listed.** DeepSeek V4 Pro costs about 4x more than DeepSeek Flash and scores lower (23 vs 41). Gemini 4 Carbon costs more than Gemini 4 Neon and scores slightly lower (60 at "high" vs 62 at "xhigh"). Users may still be on them, so they stay as starting points, and the engine will move them to the better, cheaper model.
- **Roles follow the provider's naming, tiers follow the data.** So DeepSeek's "flagship" (v4-pro) is in the cheapest tier, and Anthropic's "mid" (Sonnet 5.5) is frontier.
- **Gemini has two mid models, and Hydrogen wins the tie.** From 1 Jan 2027 Hydrogen and 3.8 Flash both cost $1.50 / $7.50. Hydrogen has independent scores (index 54, plus task scores); 3.8 Flash has none, and Google calls it previous-generation, so the tie-break picks Hydrogen.
- **DeepSeek has two models, not three.** Flash fills both the mid and small roles.
- **Index scores depend on reasoning effort.** AA tests each model at the setting shown in brackets. A user running at lower effort gets lower quality, but also fewer output tokens.
- **Untiered models are starting points only.** Older models in PRICING_SOURCES.md (gpt-5.x, gpt-4o, Sonnet 4.6, Haiku 4.5, Gemini 2.5/3.1 Flash-Lite, Magistral and others) can be a line's current model, but are never suggested as a target.
- **Together instead of Groq.** The brief suggests Llama on Groq or Together. Neither publishes a Llama inference price: Groq lists Llama as "Contact Sales", and Together's serverless list has no Llama models. I picked the provider that can fill three tiers with public per-token prices, and filled the slot with open-weight models from other labs.
- **Together mid is GLM-5.3, not a cheaper "Flash" model.** GLM-5.3 Flash ($0.15 / $0.50, MIT licence, AA index 28) and DeepSeek V4.1 Flash ($0.30 / $1.20) are cheaper. But the GLM-5.3 Flash card publishes its scores only as an image, and DeepSeek already has its own provider row. GLM-5.3 has a full text benchmark table and is compared directly against Kimi K3.1 Pro on Moonshot's card.
- **Unscored models rely on vendor benchmarks.** GLM-5.3, Qwen3.5 9B, Gemini 3.8 Flash and Ministral 3 8B have no AA score, so they are placed using the labs' own published tables, which are less trustworthy than an independent leaderboard.
