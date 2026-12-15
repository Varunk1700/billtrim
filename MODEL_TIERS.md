# Model quality tiers

Tiers per task type, each placement backed by a public benchmark, leaderboard or provider doc.

_TODO: OpenAI, Anthropic, Google, Mistral and DeepSeek. Candidates are marked in PRICING_SOURCES.md._

## Together AI (hosted open-weight)

| Tier | Model (API string) | Price in / out per 1M | Weights and licence | Evidence |
|---|---|---|---|---|
| Flagship | moonshotai/Kimi-K3.1-Pro | $2.00 / $10.00 | Open weights, Kimi K3.1 Pro License. 2.8T total / 104B active (MoE) | Highest-ranked open-weight model on Artificial Analysis (Intelligence Index v5.0.2: 47). Model card: GPQA Diamond 94.2 (Claude Opus 5.5: 93.9), HLE-Full 51.1, Terminal-Bench 4.0 65.7, DeepSWE v1.1 75.5 |
| Mid | zai-org/GLM-5.3 | $1.26 / $3.96 | Open weights, GLM-5.3 licence. 753B params (MoE) | On the Kimi K3.1 Pro card, same harness: GPQA Diamond 91.7, HLE-Full 43.0 (text only), Terminal-Bench 4.0 41.8, DeepSWE 66.9, all below K3.1 Pro. The GLM-5.3 card shows it close to Kimi K3 on agentic coding (Terminal Bench 2.1 88.2 vs 88.3; DeepSWE 66.9 vs 67.5) |
| Small | Qwen/Qwen3.5-9B | $0.17 / $0.25 | Open weights, Apache-2.0. 9B params | Model card: MMLU-Pro 82.5, GPQA Diamond 81.7, IFEval 91.5, TAU2-Bench 79.1, level with gpt-oss-120b (80.8 / 80.1 / 88.9) on knowledge and instruction following. Weaker at code: LiveCodeBench v6 65.6 vs 82.7 for gpt-oss-120b |

Sources, all checked 2026-12-15:
- https://artificialanalysis.ai/models/open-source
- https://huggingface.co/moonshotai/Kimi-K3.1-Pro
- https://huggingface.co/zai-org/GLM-5.3
- https://huggingface.co/Qwen/Qwen3.5-9B

## Where I used judgment

- **Together instead of Groq.** The brief suggests Llama on Groq or Together. Neither publishes a Llama inference price: Groq lists Llama as "Contact Sales", and Together's serverless list has no Llama models. I picked the provider that can fill three tiers with public per-token prices, and filled the slot with open-weight models from other labs.
- **Mid is GLM-5.3, not a cheaper "Flash" model.** GLM-5.3 Flash ($0.15 / $0.50, MIT licence) and DeepSeek V4.1 Flash ($0.30 / $1.20) are cheaper. But the GLM-5.3 Flash card publishes its scores only as an image, and DeepSeek already has its own provider row. GLM-5.3 has a full text benchmark table and is compared directly against Kimi K3.1 Pro on Moonshot's card. Revisit once readable scores for GLM-5.3 Flash exist.
- **Most of the evidence is self-reported by the vendors.** Only the Kimi K3.1 Pro ranking comes from an independent leaderboard. Artificial Analysis lists neither GLM-5.3 nor Qwen3.5 9B. I mostly used cross-vendor comparisons, where one lab's card scores another lab's model under the same harness, but those are still vendor-run.
- **The small tier is "cheapest that works", not frontier.** Qwen3.5 9B matches much larger models on knowledge benchmarks but trails at code. It should not be the downgrade target for code or agentic lines that need "good enough" quality.
