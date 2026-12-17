import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { buildReport } from "@/lib/report/report";
import { decodeWorkload } from "@/lib/report/share";
import Dashboard from "../../ui/dashboard/dashboard";
import { usd } from "../../ui/format";

export const viewport: Viewport = { themeColor: "#0b0b0a" };


export async function generateMetadata({ params }: PageProps<"/r/[code]">): Promise<Metadata> {
  const { code } = await params;
  const workload = decodeWorkload(code);
  // The page answers 200 even here (notFound runs after the streamed shell), so keep a
  // bad link out of search results.
  if (!workload) return { title: "Report not found · BillTrim", robots: { index: false, follow: false } };
  const { estimate, verdict } = buildReport(workload);
  const title =
    verdict !== "efficient"
      ? `${usd(estimate.annualSaving)} a year off an LLM bill · BillTrim`
      : `An LLM bill not worth migrating yet · BillTrim`;
  const description = `${workload.lines.length} workload${workload.lines.length === 1 ? "" : "s"} priced from published rates: ${usd(estimate.currentMonthly)} a month today, ${usd(estimate.optimisedMonthly)} trimmed.`;
  return {
    title,
    description,
    alternates: { canonical: `/r/${code}` },
    openGraph: { title, description, url: `/r/${code}`, type: "article", siteName: "BillTrim" },
    twitter: { card: "summary_large_image", title, description },
  };
}

/**
 * Rendered on each request, never cached by code: a code can run to thousands of
 * characters, too long to be a file name, and the engine takes a millisecond anyway.
 */
export default function ReportPage({ params }: PageProps<"/r/[code]">) {
  return (
    <Suspense fallback={<div className="db-wait" aria-busy="true" />}>
      {params.then(({ code }) => (
        <Report code={code} />
      ))}
    </Suspense>
  );
}

function Report({ code }: { code: string }) {
  const workload = decodeWorkload(code);
  if (!workload) notFound();
  return <Dashboard report={buildReport(workload)} workload={workload} code={code} />;
}
