import type { Lever } from "@/lib/engine/cost";
import type { QualityRequirement, TaskType } from "@/lib/workload/schema";

/** Shared by the form (a client component) and the report (a server component). */
export const TASK_LABEL: Record<TaskType, string> = {
  chat: "Chat",
  classification: "Classification / extraction",
  summarisation: "Summarisation",
  code: "Code generation",
  rag: "RAG / Q&A",
  agentic: "Agentic / multi-step",
};

export const QUALITY_LABEL: Record<QualityRequirement, string> = {
  frontier: "Must stay frontier",
  good_enough: "Good enough is fine",
  cheapest: "Cheapest that works",
};

export const LEVER_LABEL: Record<Lever, string> = {
  downgrade: "Cheaper model",
  caching: "Prompt caching",
  batch: "Batch pricing",
  routing: "Routing",
  committed: "Committed capacity",
};

/** Why each lever sits where it does in the order (the engine applies them top to bottom). */
export const LEVER_NOTE: Record<Lever, string> = {
  downgrade: "First, so every later lever is priced on the model you would actually run.",
  caching: "Cached prefix reads at the new model's own cache price, so no saving is counted on a model you're leaving.",
  batch: "Only the share of requests that can wait a day, at the provider's batch rate.",
  routing: "Simple requests to a small model, counted only when a benchmark backs the small model on them.",
  committed: "Meterline's committed-use capacity: a flat 20% off list, assumed, applied last on what is left.",
};
