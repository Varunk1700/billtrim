import type { TaskType } from "../workload/schema";
import type { ModelPricing } from "./catalog";

/**
 * Task-specific benchmark evidence, used to check that a cheaper model is good enough
 * for the line's actual task, not just on the overall index.
 *
 * Every score is copied from the Artificial Analysis leaderboard (checked 2026-12-15),
 * at the same reasoning setting as the model's index score in MODEL_TIERS.md, and is
 * listed in that document's "Task evidence" table. catalog.test.ts checks they match.
 */

export type Benchmark = "frontiercode" | "automationbench" | "lcr";

export const BENCHMARKS: Record<Benchmark, { name: string; measures: string; url: string }> = {
  frontiercode: {
    name: "FrontierCode-AA 2.0",
    measures: "agentic software engineering in open-source repositories",
    url: "https://artificialanalysis.ai/evaluations/frontiercode-2-0",
  },
  automationbench: {
    name: "AutomationBench-AA",
    measures: "agentic task completion across simulated SaaS apps",
    url: "https://artificialanalysis.ai/evaluations/automationbench-aa",
  },
  lcr: {
    name: "AA-LCR",
    measures: "reasoning over long documents",
    url: "https://artificialanalysis.ai/evaluations/artificial-analysis-long-context-reasoning",
  },
};

/**
 * Which benchmark stands in for each task type. Chat and classification have no
 * independent benchmark that covers these models, so they have none, and any switch on
 * those lines is shown as unverified.
 */
export const TASK_BENCHMARK: Record<TaskType, Benchmark | null> = {
  code: "frontiercode",
  agentic: "automationbench",
  rag: "lcr",
  summarisation: "lcr",
  chat: null,
  classification: null,
};

/**
 * A cheaper model is unsuitable for a task if it scores more than this many points
 * below the current model on the task's benchmark (scores are percentages).
 */
export const MAX_TASK_DROP_POINTS = 10;

export interface TaskScores {
  /** Reasoning setting the scores were measured at, as Artificial Analysis labels it. */
  setting: string;
  scores: Partial<Record<Benchmark, number>>;
}

/** Keyed by "provider/id". A model missing here, or a benchmark missing for it, has no score. */
export const TASK_SCORES: Record<string, TaskScores> = {
  "openai/gpt-6.3-astra": { setting: "max", scores: { frontiercode: 48.4, automationbench: 76.2 } },
  "openai/gpt-6.2-sol": { setting: "max", scores: { frontiercode: 44.4, automationbench: 71.3 } },
  "openai/gpt-6.1-terra": { setting: "max", scores: { frontiercode: 42.1, automationbench: 60.2, lcr: 82.7 } },
  "openai/gpt-6-luna": { setting: "max", scores: { frontiercode: 25.2, automationbench: 53.2, lcr: 83.3 } },
  "anthropic/claude-fable-5-2": { setting: "max", scores: { frontiercode: 48.8, automationbench: 76.4, lcr: 83.3 } },
  "anthropic/claude-opus-5-5": { setting: "max", scores: { frontiercode: 46.9, automationbench: 69.5, lcr: 84.7 } },
  "anthropic/claude-sonnet-5-5": { setting: "max", scores: { frontiercode: 41.9, automationbench: 71.8, lcr: 82.7 } },
  "anthropic/claude-haiku-5-5": { setting: "max", scores: { frontiercode: 34.9, automationbench: 35.4, lcr: 82.7 } },
  "google/gemini-4-carbon": { setting: "high", scores: { frontiercode: 40.6, automationbench: 77.8 } },
  "google/gemini-4-neon": { setting: "xhigh", scores: { frontiercode: 44.4, automationbench: 79.3 } },
  "google/gemini-4-hydrogen": { setting: "xhigh", scores: { frontiercode: 39.0, automationbench: 76.1 } },
  "google/gemini-3.5-flash-lite": { setting: "default", scores: { frontiercode: 6.0, automationbench: 25.0, lcr: 76.0 } },
  "mistral/mistral-large-4": { setting: "high", scores: { frontiercode: 15.0, automationbench: 57.8 } },
  "mistral/mistral-small-4": { setting: "reasoning", scores: { frontiercode: 0.0, automationbench: 1.0, lcr: 49.7 } },
  "mistral/ministral-3-8b": { setting: "default", scores: { automationbench: 0.5, lcr: 25.7 } },
  "deepseek/deepseek-v4-pro": { setting: "max", scores: { frontiercode: 17.1, automationbench: 56.7, lcr: 80.3 } },
  "deepseek/deepseek-flash": { setting: "max", scores: { frontiercode: 28.4, automationbench: 73.4 } },
  "together/moonshotai/Kimi-K3.1-Pro": { setting: "default", scores: { frontiercode: 25.5, automationbench: 73.3, lcr: 86.3 } },
  "together/Qwen/Qwen3.5-9B": { setting: "reasoning", scores: { automationbench: 1.0, lcr: 70.0 } },
};

export function taskScore(model: ModelPricing, benchmark: Benchmark): number | null {
  return TASK_SCORES[`${model.provider}/${model.id}`]?.scores[benchmark] ?? null;
}
