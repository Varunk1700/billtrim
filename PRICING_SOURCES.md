# Pricing sources

Every price used by the cost engine, with the official URL and the date it was checked.
All prices are USD per 1M tokens, standard (synchronous) tier, unless noted.

Each model's role in its provider's lineup (flagship / mid / small) is marked in
brackets, following the provider's own naming. The cost engine downgrades one role at
a time. Quality tiers (frontier / good_enough / cheapest) and their benchmarks are in
MODEL_TIERS.md. Older models without a tier are listed because users may be on them
today; they can be a starting point but are never suggested.

## OpenAI

- gpt-6.3-astra [flagship]: input $8.00 / output $40.00 per 1M tokens -- https://developers.openai.com/api/docs/pricing -- checked 2026-12-15
- gpt-6.2-sol [mid]: input $2.00 / output $10.00 per 1M tokens -- https://developers.openai.com/api/docs/pricing -- checked 2026-12-15
- gpt-6.1-terra [mid]: input $1.00 / output $5.00 per 1M tokens -- https://developers.openai.com/api/docs/pricing -- checked 2026-12-15
- gpt-6-luna [small]: input $0.10 / output $0.50 per 1M tokens -- https://developers.openai.com/api/docs/pricing -- checked 2026-12-15
- gpt-5.5 [flagship]: input $5.00 / output $30.00 per 1M tokens -- https://developers.openai.com/api/docs/pricing -- checked 2026-12-15
- gpt-5.4 [flagship]: input $2.50 / output $15.00 per 1M tokens -- https://developers.openai.com/api/docs/pricing -- checked 2026-12-15
- gpt-5.4-mini [small]: input $0.75 / output $4.50 per 1M tokens -- https://developers.openai.com/api/docs/pricing -- checked 2026-12-15
- gpt-5.4-nano [small]: input $0.20 / output $1.25 per 1M tokens -- https://developers.openai.com/api/docs/pricing -- checked 2026-12-15
- gpt-4o [flagship]: input $2.50 / output $10.00 per 1M tokens -- https://developers.openai.com/api/docs/pricing -- checked 2026-12-15
- gpt-4o-mini [small]: input $0.15 / output $0.60 per 1M tokens -- https://developers.openai.com/api/docs/pricing -- checked 2026-12-15

Cached input: gpt-6.3-astra $0.40, gpt-6.2-sol $0.10, gpt-6.1-terra $0.05, gpt-6-luna $0.01, gpt-5.5 $0.50, gpt-5.4 $0.25, gpt-5.4-mini $0.075, gpt-5.4-nano $0.02, gpt-4o $1.25, gpt-4o-mini $0.075.
Cache writes: the GPT-6.x models charge 1.25x input for a 30-minute cache write (astra $10, sol $2.50, terra $1.25, luna $0.125) and 2.5x for 12 hours. gpt-5.5 and gpt-5.4 list no write charge, and the older models have no write column.
Batch: input, output, cached input and cache writes are all 50% of standard (for example gpt-6.2-sol: $1.00 in / $0.05 cached / $1.25 write / $5.00 out; gpt-5.4 cached is $0.13). The Batch table shows no cached price for gpt-4o or gpt-4o-mini.
Long context (above 272K input tokens): gpt-6.3-astra $16 / $60 (cached $0.80), gpt-6.2-sol $4 / $15, gpt-6.1-terra $2 / $7.50, gpt-6-luna $0.20 / $0.75, gpt-5.5 $10 / $45, gpt-5.4 $5 / $22.50. Batch long-context rates are half of these. The page says the long rates apply to the whole request for gpt-6.3-astra, and we assume the same for the others.
The legacy models (gpt-5.x, gpt-4o) and the long-context and Batch columns are in the Markdown version of the same page (https://developers.openai.com/api/docs/pricing.md). The rendered page only shows the GPT-6.x short-context table.

## Anthropic

- claude-fable-5-2 [flagship]: input $8 / output $40 per 1M tokens -- https://platform.claude.com/docs/en/about-claude/pricing -- checked 2026-12-15
- claude-opus-5-5 [flagship]: input $4 / output $20 per 1M tokens -- https://platform.claude.com/docs/en/about-claude/pricing -- checked 2026-12-15
- claude-sonnet-5-5 [mid]: input $2 / output $10 per 1M tokens -- https://platform.claude.com/docs/en/about-claude/pricing -- checked 2026-12-15
- claude-sonnet-4-6 [mid]: input $3 / output $15 per 1M tokens -- https://platform.claude.com/docs/en/about-claude/pricing -- checked 2026-12-15
- claude-haiku-5-5 [small] (prompts up to 100K tokens): input $0.10 / output $0.50 per 1M tokens -- https://platform.claude.com/docs/en/about-claude/pricing -- checked 2026-12-15
- claude-haiku-4-5 [small]: input $1 / output $5 per 1M tokens -- https://platform.claude.com/docs/en/about-claude/pricing -- checked 2026-12-15

Cache read (hit): Fable 5.2 $0.20 (0.025x), Opus 5.5 $0.20 (0.05x), Sonnet 5.5 $0.10 (0.05x), Sonnet 4.6 $0.30 (0.1x), Haiku 5.5 $0.01 (0.1x), Haiku 4.5 $0.10 (0.1x).
Cache write: 1.25x base input for a 5-minute TTL, 2x for 1 hour. The engine should charge the write on top of the read.
Batch: 50% off input and output. The page says caching multipliers stack with the Batch discount.
Long context: Haiku 5.5 costs $0.50 / $2.50 when the prompt is over 100K tokens (cache reads and writes count toward the 100K). Other 4.6+ models have no long-context surcharge.
Note: the Claude 4.7+ tokenizer produces about 30% more tokens for the same text. Worth a caveat if we compare token counts across providers.

## Google (Gemini)

- gemini-4-carbon [flagship]: input $4.00 / output $20.00 per 1M tokens -- https://aistudio.google.com/docs/pricing -- checked 2026-12-15
- gemini-4-neon [flagship]: input $3.00 / output $15.00 per 1M tokens -- https://aistudio.google.com/docs/pricing -- checked 2026-12-15
- gemini-4-hydrogen [mid]: input $1.50 / output $7.50 per 1M tokens -- https://aistudio.google.com/docs/pricing -- checked 2026-12-15
- gemini-3.8-flash [mid]: input $1.50 / output $7.50 per 1M tokens (from 2027-01-01; $0.75 / $3.75 until 2026-12-31) -- https://aistudio.google.com/docs/pricing -- checked 2026-12-15
- gemini-3.5-flash-lite [small]: input $0.30 / output $2.50 per 1M tokens -- https://aistudio.google.com/docs/pricing -- checked 2026-12-15
- gemini-3.1-flash-lite [small]: input $0.25 / output $1.50 per 1M tokens -- https://aistudio.google.com/docs/pricing -- checked 2026-12-15
- gemini-2.5-flash-lite [small]: input $0.10 / output $0.40 per 1M tokens -- https://aistudio.google.com/docs/pricing -- checked 2026-12-15
- gemini-3.1-pro-preview [flagship] (prompts up to 200K tokens): input $2.00 / output $12.00 per 1M tokens -- https://aistudio.google.com/docs/pricing -- checked 2026-12-15

Context caching: Carbon $0.20, Neon $0.15, Hydrogen $0.075, 3.8 Flash $0.15 (from 2027-01-01), 3.5 Flash-Lite $0.03, 3.1 Flash-Lite $0.025, 2.5 Flash-Lite $0.01, 3.1 Pro $0.20. Gemini 4 models support implicit caching only. Explicit caches also charge storage per hour, which we ignore by assuming implicit caching.
From 2027-01-12, cache writes on all Gemini 4 models cost 1.25x base input.
Batch: 50% off input and output, with cached reads also halved (checked on the Batch tab for Carbon, Neon, Hydrogen, 3.8 Flash and 3.5/3.1 Flash-Lite). Exceptions: 2.5 Flash-Lite ($0.01) and 3.1 Pro ($0.20, or $0.40 above 200K) keep their standard cache price in Batch. 3.1 Pro above 200K: standard $4 / $18, batch $2 / $9.
Cache writes: we assume the 1.25x Gemini 4 write price also applies to the Batch input price (the page doesn't say).
Gemini 4 Argon is deprecated as of today: requests route to Carbon at Carbon prices.
Text prices only. Audio input costs more on several models.

## Mistral

- mistral-large-4 [flagship]: input $0.70 / output $2.10 per 1M tokens -- https://docs.mistral.ai/inference/pricing -- checked 2026-12-15
- magistral-medium [mid]: input $2.00 / output $5.00 per 1M tokens -- https://docs.mistral.ai/inference/pricing -- checked 2026-12-15
- mistral-small-4 [mid]: input $0.15 / output $0.60 per 1M tokens -- https://docs.mistral.ai/inference/pricing -- checked 2026-12-15
- magistral-small [mid]: input $0.50 / output $1.50 per 1M tokens -- https://docs.mistral.ai/inference/pricing -- checked 2026-12-15
- ministral-3-14b [small]: input $0.20 / output $0.20 per 1M tokens -- https://docs.mistral.ai/inference/pricing -- checked 2026-12-15
- ministral-3-8b [small]: input $0.15 / output $0.15 per 1M tokens -- https://docs.mistral.ai/inference/pricing -- checked 2026-12-15
- ministral-3-3b [small]: input $0.10 / output $0.10 per 1M tokens -- https://docs.mistral.ai/inference/pricing -- checked 2026-12-15

Cached input: only Mistral Large 4 lists one ($0.07). Other Mistral models show no cache price, so the caching lever is 0 for them.
Batch: the Batch tab on the same page shows exactly 50% of standard for every model. Large 4 cached input in Batch is $0.035, so caching and batch stack.
The marketing page FAQ (mistral.ai/pricing) quotes Mistral Large at $0.5 / $1.5, which conflicts with the docs table. We use the docs table.
Mistral Medium and Codestral (chat) are not on the price table.

## DeepSeek

- deepseek-v4-pro [flagship]: input $1.32 / output $3.96 per 1M tokens (peak) -- https://api-docs.deepseek.com/quick_start/pricing -- checked 2026-12-15
- deepseek-flash [mid and small]: input $0.30 / output $1.20 per 1M tokens (peak) -- https://api-docs.deepseek.com/quick_start/pricing -- checked 2026-12-15

Cache hit input (peak): v4-pro $0.044, flash $0.006. Caching is automatic.
Off-peak is exactly half of peak. Peak is 01:00-04:00 and 06:00-10:00 UTC, Monday to Friday. We use peak prices so we don't overstate savings.
No batch API, so the batch lever is 0.
Only two models are listed: deepseek-flash (DeepSeek-V4.1-Flash-1214) and deepseek-v4-pro (DeepSeek-V4-Pro-0813). The old deepseek-chat and deepseek-reasoner names are not on the page. Prices show a "$" with no currency code. The English docs have always been in USD, but this is unconfirmed.

## Together AI (hosted open-weight)

- moonshotai/Kimi-K3.1-Pro [flagship]: input $2.00 / output $10.00 per 1M tokens -- https://www.together.ai/pricing -- checked 2026-12-15
- zai-org/GLM-5.3 [mid]: input $1.26 / output $3.96 per 1M tokens -- https://www.together.ai/pricing -- checked 2026-12-15
- Qwen/Qwen3.5-9B [small]: input $0.17 / output $0.25 per 1M tokens -- https://www.together.ai/pricing -- checked 2026-12-15

The three prices are from the serverless inference table, not the fine-tuning table. They match the serverless model list at https://docs.together.ai/docs/serverless/models (checked 2026-12-15), which also confirms that the API model strings above are live on the serverless API.
Cached input: Kimi K3.1 Pro $0.20, GLM-5.3 $0.234. Qwen3.5 9B lists no cache price, so the caching lever is 0 for it.
Batch: the 50% batch discount covers only two audio models (whisper-large-v3, parakeet-tdt-0.6b-v3). Other models "run at standard rates", so the batch lever is 0 on Together -- https://docs.together.ai/docs/batch-inference -- checked 2026-12-15
Standard (global) prices only. US geo-pinned inference costs 25% more, and we don't model it.

Why Together and not Groq: Groq lists Llama 3.3 70B and Llama 3.1 8B as "Contact Sales" with no public price. Its only priced general models were gpt-oss-120b ($0.33 / $0.71), gpt-oss-20b ($0.17 / $0.36) and a preview Qwen3.8 27B that costs more than the 120B, which is not enough for three tiers (https://console.groq.com/docs/models, checked 2026-12-15). Together has no Llama on serverless either, so the slot holds open-weight models from other labs. See MODEL_TIERS.md.
