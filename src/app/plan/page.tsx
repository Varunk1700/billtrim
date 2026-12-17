import type { Metadata, Viewport } from "next";
import GridField from "../ui/grid-field";
import PlanFlow from "../ui/plan-flow";
import "../ui/landing.css";

export const metadata: Metadata = {
  title: "Describe your workload · BillTrim",
  description: "One line per job your LLMs do: model, requests a month, prompt and response length, task and quality bar.",
};

export const viewport: Viewport = { themeColor: "#f5f3ee" };

export default function PlanPage() {
  return (
    <>
      <GridField />
      <PlanFlow />
    </>
  );
}
