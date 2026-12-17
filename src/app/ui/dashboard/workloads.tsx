import type { ModelOption } from "@/lib/engine/compare";
import type { LineResult, RoutingDecision } from "@/lib/engine/cost";
import type { TaskEvidence } from "@/lib/engine/downgrade";
import type { QualityTier } from "@/lib/pricing/catalog";
import type { Report, ReportLine } from "@/lib/report/report";
import { PROVIDER_LABEL } from "@/lib/workload/draft";
import { compact, percent, usd } from "../format";
import { LEVER_LABEL, QUALITY_LABEL, TASK_LABEL } from "../labels";

type Ok = Extract<LineResult, { status: "ok" }>;

const TIER: Record<QualityTier, string> = { frontier: "Frontier", good_enough: "Good enough", cheapest: "Cheapest that works" };
const ROLE: Record<ModelOption["role"], string> = { flagship: "flagship", mid: "mid-tier", small: "small" };

export const lineName = (l: ReportLine | undefined, i: number) => l?.line.label.trim() || `Line ${i + 1}`;

function evidenceChip(e: TaskEvidence | null): { label: string; ok: boolean } {
  if (!e) return { label: "Not benchmarked", ok: false };
  if (e.status === "supported") return { label: `${e.benchmark!.name} ${e.candidateScore} vs ${e.currentScore}`, ok: true };
  if (e.status === "missing_score") return { label: `No ${e.benchmark!.name} score`, ok: false };
  if (e.status === "too_low") return { label: `${e.benchmark!.name} too low`, ok: false };
  return { label: "No task benchmark", ok: false };
}

function routingSummary(d: RoutingDecision): string {
  const share = percent(d.share);
  switch (d.outcome) {
    case "routed":
      return `Routes ${share} of simple requests to ${d.model!.name}, backed by a benchmark. Counted.`;
    case "unverified":
      return `Could send ${share} of simple requests to ${d.model!.name}. Not counted: no benchmark backs it.`;
    case "subset_score_too_low":
      return "The small model scores too low on simple requests, so nothing is routed.";
    case "already_small":
      return "Already on a small model, so there is nothing to route to.";
    case "no_model":
      return "This provider has no small model to route to.";
    case "quality_below_requirement":
      return "No small model meets this line's quality bar, so nothing is routed.";
    case "not_cheaper":
      return "Routing would not lower this line's cost, so it is off.";
  }
}

/** One expandable row per workload line, biggest saving first. */
export default function Workloads({ report }: { report: Report }) {
  const rows = report.lines
    .map((item, index) => ({ item, index }))
    .sort((a, b) => saving(b.item) - saving(a.item) || a.index - b.index);
  const max = Math.max(1e-9, ...rows.map((r) => saving(r.item)));
  return (
    <div className="wl">
      <div className="wl__head mono" aria-hidden="true">
        <span>Workload</span>
        <span>Today</span>
        <span>Recommended</span>
        <span>Saving a month</span>
      </div>
      {rows.map(({ item, index }, k) => (
        <Row key={item.line.id} item={item} name={lineName(item, index)} max={max} open={k === 0} />
      ))}
    </div>
  );
}

const saving = (l: ReportLine) => (l.result.status === "ok" ? l.result.currentMonthly - l.result.optimisedMonthly : -1);

function Row({ item, name, max, open }: { item: ReportLine; name: string; max: number; open: boolean }) {
  const meta = `${TASK_LABEL[item.line.taskType]} · ${compact(item.line.requestsPerMonth)} req/mo · ${percent(item.shareOfSpend)} of bill`;
  if (item.result.status !== "ok") {
    return (
      <div className="wl__row wl__row--off">
        <span className="wl__name">
          {name}
          <small>{meta}</small>
        </span>
        <span className="wl__note">No price for {item.result.modelId}, so this line is left out of the totals.</span>
      </div>
    );
  }
  const r = item.result;
  const s = r.currentMonthly - r.optimisedMonthly;
  const changed = r.finalModel !== r.currentModel;
  return (
    <details className="wl__item" open={open}>
      <summary className="wl__row">
        <span className="wl__name">
          {name}
          <small>{meta}</small>
          <small className="wl__why">{r.reason}</small>
        </span>
        <span className="wl__model">
          <span className="sr-only">Today: </span>
          {r.currentModel.name}
          <small className="num">{usd(r.currentMonthly)}</small>
        </span>
        <span className={`wl__model${changed ? " wl__model--new" : ""}`}>
          <span className="sr-only">Recommended: </span>
          {changed ? r.finalModel.name : "Keep model"}
          <small className="num">{usd(r.optimisedMonthly)}</small>
        </span>
        <span className="wl__save">
          <span className="sr-only">Saving: </span>
          <span className={`num${s > 0 ? " go" : ""}`}>{s > 0 ? `−${usd(s)}` : "$0"}</span>
          <span className="wl__bar" aria-hidden="true">
            <span style={{ "--w": s > 0 ? s / max : 0 } as React.CSSProperties} />
          </span>
          <small className="num">{s > 0 ? `${percent(r.currentMonthly > 0 ? s / r.currentMonthly : 0)} less` : "no change"}</small>
        </span>
        <span className="wl__chev" aria-hidden="true" />
      </summary>
      <Detail item={item} r={r} />
    </details>
  );
}

function Detail({ item, r }: { item: ReportLine; r: Ok }) {
  const changed = r.finalModel !== r.currentModel;
  const ev = changed ? evidenceChip(r.downgrade.evidence) : null;
  const applied = r.levers.filter((lv) => lv.applied && lv.saving > 0);
  const options = item.comparison?.options ?? [];
  return (
    <div className="wl__detail">
      <p className="wl__reason">{r.reason}</p>
      <dl className="facts">
        <div>
          <dt>Quality bar</dt>
          <dd>{QUALITY_LABEL[item.line.quality]}</dd>
        </div>
        <div>
          <dt>Evidence</dt>
          <dd>
            {ev ? <span className={`chip ${ev.ok ? "chip--go" : "chip--warn"}`}>{ev.label}</span> : "Model unchanged"}
            {r.downgrade.confidence && <span className="facts__aside"> · {r.downgrade.confidence === "supported" ? "backed by a benchmark" : "uncertain"}</span>}
          </dd>
        </div>
        <div>
          <dt>Routing</dt>
          <dd>{routingSummary(r.routingDecision)}</dd>
        </div>
        <div>
          <dt>Trade-off</dt>
          <dd>{r.downgrade.tradeoff}</dd>
        </div>
      </dl>
      {applied.length > 0 && (
        <ul className="levers" aria-label="Saving by lever on this line">
          {applied.map((lv) => (
            <li key={lv.lever}>
              <i className={`sw lv-${lv.lever}`} aria-hidden="true" />
              {LEVER_LABEL[lv.lever]} <b className="num">−{usd(lv.saving)}</b>
            </li>
          ))}
        </ul>
      )}
      {options.length > 0 && (
        <>
          <h3 className="wl__sub mono">Top {options.length} models that clear your bar</h3>
          <ol className="opts">
            {options.map((o) => {
              const e = evidenceChip(o.evidence);
              return (
                <li key={o.model.id} className={`opt${o.recommended ? " opt--pick" : ""}`}>
                  <div className="opt__top">
                    <span className="opt__name">
                      {o.model.name}
                      <small>
                        {PROVIDER_LABEL[o.model.provider]} · {ROLE[o.role]}
                      </small>
                    </span>
                    {o.recommended && <span className="chip chip--signal">Our pick</span>}
                  </div>
                  <p className="opt__price num">
                    {usd(o.monthlyCost)}
                    <span> a month at list</span>
                  </p>
                  <p className={`opt__delta num${o.changeVsCurrent < 0 ? " go" : ""}`}>
                    {o.changeVsCurrent < 0 ? "−" : "+"}
                    {percent(Math.abs(o.changeVsCurrent))} vs {r.currentModel.name}
                  </p>
                  <p className="opt__chips">
                    <span className="chip">{o.model.qualityTier ? TIER[o.model.qualityTier] : "Not tiered"}</span>
                    <span className={`chip ${e.ok ? "chip--go" : "chip--warn"}`}>{e.label}</span>
                  </p>
                  <p className="opt__trade">{o.tradeoff}</p>
                </li>
              );
            })}
          </ol>
        </>
      )}
      {r.downgrade.steps.length > 0 && (
        <details className="how">
          <summary>How we decided</summary>
          <ol>
            {r.downgrade.steps.map((st, i) => (
              <li key={i}>{st.note}</li>
            ))}
            <li>{r.routingDecision.note}</li>
          </ol>
        </details>
      )}
    </div>
  );
}
