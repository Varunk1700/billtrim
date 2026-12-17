import Link from "next/link";
import { CHECKED } from "@/lib/pricing/catalog";
import { modelSpend, niceTicks, waterfall } from "@/lib/report/charts";
import { EFFICIENT_THRESHOLD, METERLINE_THRESHOLD, type Report } from "@/lib/report/report";
import type { Workload } from "@/lib/workload/schema";
import { PROVIDER_LABEL } from "@/lib/workload/draft";
import { compact, day, percent, usd } from "../format";
import { LEVER_LABEL, LEVER_NOTE } from "../labels";
import Odometer from "../odometer";
import Actions from "./actions";
import ScanGate from "./scan-gate";
import Workloads, { lineName } from "./workloads";
import "./dashboard.css";

/**
 * The report, as a dark dashboard. Everything on it is the engine's Report formatted, never
 * recomputed: the charts read the same lever totals and line results as the CSV download.
 * Server-rendered, so a shared link shows the full report before any script runs.
 */

interface Props {
  report: Report;
  workload: Workload;
  code: string;
}

const css = (vars: Record<string, string | number>) => vars as React.CSSProperties;

function headline(report: Report): { title: string; text: string } {
  const e = report.estimate;
  const n = report.lines.length;
  const priced = report.lines.filter((l) => l.result.status === "ok").length;
  if (priced === 0 || e.currentMonthly === 0) {
    return { title: "Nothing to price yet.", text: "None of these lines has a model in our price table or any traffic, so there is no bill to trim." };
  }
  const lines = `${n} workload${n === 1 ? "" : "s"}`;
  if (report.verdict === "efficient") {
    return {
      title: "Not worth a migration yet.",
      text: `Your ${lines} cost ${usd(e.currentMonthly)} a month at list price. The best we can find saves ${usd(e.monthlySaving)} of it, and under ${usd(EFFICIENT_THRESHOLD)} a month rarely pays for the work of switching.`,
    };
  }
  return {
    title: `Cut ${percent(report.savingShare)} from your LLM bill.`,
    text: `Your ${lines} cost ${usd(e.currentMonthly)} a month at list price. The same work fits in ${usd(e.optimisedMonthly)}, ${percent(report.savingShare)} less, without dropping below the quality bar you set.`,
  };
}

export default function Dashboard({ report, workload, code }: Props) {
  const e = report.estimate;
  const { title, text } = headline(report);
  const requests = workload.lines.reduce((s, l) => s + l.requestsPerMonth, 0);
  const cut = report.savingShare;

  return (
    <div className="db" data-verdict={report.verdict}>
      <a className="skip" href="#report">
        Skip to the report
      </a>
      <header className="db-top">
        <div className="db-top__in">
          <Link className="mark mark--dark" href="/" aria-label="BillTrim home">
            <span className="mark__glyph" aria-hidden="true" />
            BillTrim
          </Link>
          <p className="db-top__crumb mono">
            Savings report <span aria-hidden="true">·</span> list prices {day(CHECKED)}
          </p>
          <Actions code={code} workload={workload} />
        </div>
      </header>

      <div className="db-shell">
        <nav className="db-rail" aria-label="Report sections">
          <ul>
            {[
              ["overview", "Overview"],
              ["workloads", "Workloads"],
              ["levers", "Levers"],
              ["models", "Models"],
              ...(e.unverified.lines.length > 0 ? [["not-counted", "Not counted"]] : []),
              ["next", "Next step"],
              ["method", "Method"],
            ].map(([id, label]) => (
              <li key={id}>
                <a href={`#${id}`}>{label}</a>
              </li>
            ))}
          </ul>
        </nav>

        <main className="db-main" id="report" tabIndex={-1}>
          <section id="overview" className="db-ov" aria-labelledby="ov-h">
            <p className="db-eyebrow mono">
              {workload.lines.length} workload{workload.lines.length === 1 ? "" : "s"} · {compact(requests)} requests a month
            </p>
            <h1 id="ov-h" className="db-h1 display" tabIndex={-1}>
              {title}
            </h1>
            <p className="db-lede">{text}</p>

            <div className="kpis">
              <article className="kpi kpi--hero" style={css({ "--k": 0 })}>
                <h2 className="kpi__label">Annual saving</h2>
                <p className={`kpi__big go${report.verdict === "efficient" ? " kpi__big--lean" : ""}`}>
                  <Odometer value={usd(e.annualSaving)} className="odo--play" delay={250} />
                </p>
                <p className="kpi__sub">
                  <span className="go num">−{usd(e.monthlySaving)}</span> a month
                  <span className="chip chip--signal num">−{percent(cut)}</span>
                </p>
              </article>
              <article className="kpi" style={css({ "--k": 1 })}>
                <h2 className="kpi__label">Today, a month</h2>
                <p className="kpi__num num">
                  <Odometer value={usd(e.currentMonthly)} className="odo--play" delay={150} />
                </p>
                <div className="kpi__bar" aria-hidden="true">
                  <span style={css({ "--w": 1 })} />
                </div>
                <p className="kpi__foot">at published list prices</p>
              </article>
              <article className="kpi" style={css({ "--k": 2 })}>
                <h2 className="kpi__label">Trimmed, a month</h2>
                <p className="kpi__num num">
                  <Odometer value={usd(e.optimisedMonthly)} className="odo--play" delay={350} />
                </p>
                <div className="kpi__bar kpi__bar--go" aria-hidden="true">
                  <span style={css({ "--w": e.currentMonthly > 0 ? e.optimisedMonthly / e.currentMonthly : 0 })} />
                </div>
                <p className="kpi__foot">same quality bar, every lever applied</p>
              </article>
              <article className="kpi kpi--ring" style={css({ "--k": 3 })}>
                <h2 className="kpi__label">Cut from today&apos;s bill</h2>
                <Ring share={cut} />
                <p className="kpi__foot">
                  {e.unverified.monthly > 0 ? `+${usd(e.unverified.monthly)} a month possible, not counted` : "verified levers only"}
                </p>
              </article>
            </div>
          </section>

          <section id="workloads" className="card card--flush" aria-labelledby="wl-h">
            <div className="card__pad">
              <CardHead id="wl-h" title="Workload by workload" note="Open a row for the reason, the evidence and the top three models" />
            </div>
            <Workloads report={report} />
          </section>

          <div className="db-grid">
            <section className="card card--wide" aria-labelledby="proj-h" style={css({ "--k": 4 })}>
              <CardHead id="proj-h" title="The next twelve months" note="Cumulative spend at today's volume" />
              <Projection current={e.currentMonthly} optimised={e.optimisedMonthly} />
            </section>
            <section id="levers" className="card" aria-labelledby="mix-h" style={css({ "--k": 5 })}>
              <CardHead id="mix-h" title="Saving by lever" note="Share of the monthly saving" />
              <LeverDonut report={report} />
            </section>
            <section className="card card--wide" aria-labelledby="bridge-h" style={css({ "--k": 6 })}>
              <CardHead id="bridge-h" title="From today's bill to trimmed" note="Each lever in the order the engine applies it" />
              <Bridge report={report} />
            </section>
            <section id="models" className="card" aria-labelledby="models-h" style={css({ "--k": 7 })}>
              <CardHead id="models-h" title="Spend by model" note="A month, today and after" />
              <Models report={report} />
            </section>
          </div>


          <div className="db-grid db-grid--2">
            {e.unverified.lines.length > 0 && <NotCounted report={report} />}
            <NextStep report={report} />
          </div>

          <Method />

          <footer className="db-foot">
            <span>BillTrim estimates from providers&apos; published list prices, checked {day(CHECKED)}. Not your invoice: negotiated discounts, free tiers and taxes aren&apos;t included.</span>
            <Link href="/plan">Price another workload</Link>
          </footer>
        </main>
      </div>
      <ScanGate code={code} report={report} />
    </div>
  );
}

function CardHead({ id, title, note }: { id: string; title: string; note: string }) {
  return (
    <header className="card__head">
      <h2 id={id}>{title}</h2>
      <p>{note}</p>
    </header>
  );
}

function Ring({ share }: { share: number }) {
  const pct = Math.max(0, Math.min(100, share * 100));
  return (
    <div className="ring">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle className="ring__track" cx="50" cy="50" r="42" pathLength={100} />
        <circle className="ring__fill" cx="50" cy="50" r="42" pathLength={100} style={css({ "--p": pct })} />
      </svg>
      <span className="ring__val num">{percent(share)}</span>
    </div>
  );
}

/** Cumulative spend over twelve months: two straight lines, the gap between them is the saving. */
function Projection({ current, optimised }: { current: number; optimised: number }) {
  const months = 12;
  const max = current * months;
  const ticks = niceTicks(max, 3);
  const top = ticks.at(-1) || 1;
  const y = (v: number) => 100 - (v / top) * 100;
  const yNow = y(current * months);
  const yTrim = y(optimised * months);
  return (
    <figure className="proj">
      <div className="proj__plot">
        <div className="proj__grid" aria-hidden="true">
          {ticks.map((t) => (
            <span key={t} data-l={t === 0 ? "$0" : usd(t)} style={css({ "--y": `${y(t)}%` })} />
          ))}
        </div>
        <svg className="proj__svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <polygon className="proj__gap" points={`0,100 100,${yNow} 100,${yTrim}`} />
          <polygon className="proj__under" points={`0,100 100,${yTrim} 100,100`} />
          <line className="proj__now" x1="0" y1="100" x2="100" y2={yNow} vectorEffect="non-scaling-stroke" />
          <line className="proj__trim" x1="0" y1="100" x2="100" y2={yTrim} vectorEffect="non-scaling-stroke" />
        </svg>
        <span className="proj__tag proj__tag--now" style={css({ "--y": `${yNow}%` })}>
          Today <b className="num">{usd(current * months)}</b>
        </span>
        <span className="proj__tag proj__tag--trim" style={css({ "--y": `${yTrim}%` })}>
          Trimmed <b className="num">{usd(optimised * months)}</b>
        </span>
        <span className="proj__tag proj__tag--gap" style={css({ "--y": `${100 - ((200 - yNow - yTrim) / 2) * 0.78}%` })}>
          Saved <b className="num">{usd((current - optimised) * months)}</b>
        </span>
        <ol className="proj__hits">
          {Array.from({ length: months }, (_, i) => {
            const m = i + 1;
            return (
              <li key={m} tabIndex={0} style={css({ "--x": `${(m / months) * 100}%` })} aria-label={`Month ${m}: today ${usd(current * m)}, trimmed ${usd(optimised * m)}`}>
                <span className="tip" role="tooltip">
                  <b>Month {m}</b>
                  <span>
                    Today <b className="num">{usd(current * m)}</b>
                  </span>
                  <span>
                    Trimmed <b className="num">{usd(optimised * m)}</b>
                  </span>
                  <span className="go">
                    Saved <b className="num">{usd((current - optimised) * m)}</b>
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
      </div>
      <figcaption className="proj__axis mono" aria-hidden="true">
        <span>Now</span>
        <span>3 mo</span>
        <span>6 mo</span>
        <span>9 mo</span>
        <span>12 mo</span>
      </figcaption>
    </figure>
  );
}

function LeverDonut({ report }: { report: Report }) {
  const steps = waterfall(report.estimate);
  const total = report.estimate.monthlySaving;
  const shown = steps.filter((s) => s.saving > 0);
  const gap = shown.length > 1 ? 0.8 : 0;
  const starts = shown.map((_, i) => shown.slice(0, i).reduce((sum, x) => sum + x.shareOfSaving * 100, 0));
  return (
    <div className="donut">
      <div className="donut__chart">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle className="donut__track" cx="60" cy="60" r="46" />
          {shown.map((s, i) => {
            const len = Math.max(0, s.shareOfSaving * 100 - gap);
            return (
              <circle
                key={s.lever}
                className={`donut__seg lv-${s.lever}`}
                cx="60"
                cy="60"
                r="46"
                pathLength={100}
                strokeDasharray={`${len} ${100 - len}`}
                strokeDashoffset={-starts[i]}
                style={css({ "--k": i })}
              />
            );
          })}
        </svg>
        <div className="donut__center">
          <span className="donut__total num go">{usd(total)}</span>
          <span>saved a month</span>
          {shown.map((s) => (
            <span key={s.lever} className={`donut__alt donut__alt--${s.lever}`} aria-hidden="true">
              <span className="num">{usd(s.saving)}</span>
              <span>{LEVER_LABEL[s.lever]}</span>
            </span>
          ))}
        </div>
      </div>
      <table className="legend">
        <caption className="sr-only">Monthly saving by lever</caption>
        <thead className="sr-only">
          <tr>
            <th scope="col">Lever</th>
            <th scope="col">Saving a month</th>
            <th scope="col">Share of saving</th>
          </tr>
        </thead>
        <tbody>
          {steps.map((s) => (
            <tr key={s.lever} className={`legend__row legend__row--${s.lever}${s.saving > 0 ? "" : " is-zero"}`}>
              <th scope="row">
                <i className={`sw lv-${s.lever}`} aria-hidden="true" />
                {LEVER_LABEL[s.lever]}
              </th>
              <td className="num">{s.saving > 0 ? usd(s.saving) : "$0"}</td>
              <td className="num">{s.saving > 0 ? percent(s.shareOfSaving) : "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A bridge (waterfall) chart: today's bill, minus each lever, down to the trimmed bill. */
function Bridge({ report }: { report: Report }) {
  const e = report.estimate;
  const steps = waterfall(e);
  const ticks = niceTicks(e.currentMonthly, 4);
  const top = ticks.at(-1) || 1;
  const pc = (v: number) => (v / top) * 100;
  return (
    <figure className="bridge">
      <div className="bridge__plot">
        <div className="bridge__grid" aria-hidden="true">
          {ticks.map((t) => (
            <span key={t} data-l={t === 0 ? "$0" : usd(t)} style={css({ "--y": `${100 - pc(t)}%` })} />
          ))}
        </div>
        <ol className="bridge__cols">
          <li className="bcol bcol--total" style={css({ "--lo": "0%", "--hi": `${pc(e.currentMonthly)}%`, "--k": 0 })} tabIndex={0}>
            <span className="bcol__track">
              <span className="bcol__bar" />
            </span>
            <span className="bcol__val num">{usd(e.currentMonthly)}</span>
            <span className="bcol__name">Today</span>
            <span className="tip" role="tooltip">
              <b>Today</b>
              <span>Every priced line as you run it now, at list price.</span>
            </span>
          </li>
          {steps.map((s, i) => (
            <li
              key={s.lever}
              className={`bcol${s.saving > 0 ? "" : " bcol--zero"}`}
              style={css({ "--lo": `${pc(s.to)}%`, "--hi": `${pc(s.from)}%`, "--k": i + 1 })}
              tabIndex={0}
            >
              <span className="bcol__track">
                <span className={`bcol__bar lv-${s.lever}`} />
              </span>
              <span className="bcol__val num">{s.saving > 0 ? `−${usd(s.saving)}` : "$0"}</span>
              <span className="bcol__name">{LEVER_LABEL[s.lever]}</span>
              <span className="tip" role="tooltip">
                <b>{LEVER_LABEL[s.lever]}</b>
                {s.saving > 0 ? (
                  <span>
                    −{usd(s.saving)} a month: {percent(s.shareOfSaving)} of the saving, {percent(s.shareOfCurrent)} of today&apos;s bill.
                  </span>
                ) : (
                  <span>Nothing on this workload.</span>
                )}
                <span className="tip__note">{LEVER_NOTE[s.lever]}</span>
              </span>
            </li>
          ))}
          <li className="bcol bcol--total bcol--end" style={css({ "--lo": "0%", "--hi": `${pc(e.optimisedMonthly)}%`, "--k": 6 })} tabIndex={0}>
            <span className="bcol__track">
              <span className="bcol__bar" />
            </span>
            <span className="bcol__val num">{usd(e.optimisedMonthly)}</span>
            <span className="bcol__name">Trimmed</span>
            <span className="tip" role="tooltip">
              <b>Trimmed</b>
              <span>What the same work costs with every counted lever applied.</span>
            </span>
          </li>
        </ol>
      </div>
    </figure>
  );
}

function Models({ report }: { report: Report }) {
  const { today, after } = modelSpend(report);
  const max = Math.max(1e-9, ...today.map((r) => r.monthly));
  const list = (rows: typeof today, kind: "now" | "after") => (
    <ul className={`mlist mlist--${kind}`}>
      {rows.slice(0, 6).map((r, i) => (
        <li key={r.id} style={css({ "--w": r.monthly / max, "--k": i })}>
          <span className="mlist__bar" aria-hidden="true" />
          <span className="mlist__name">
            {r.name}
            <small>{PROVIDER_LABEL[r.provider as keyof typeof PROVIDER_LABEL] ?? r.provider}</small>
          </span>
          <span className="mlist__val num">{usd(r.monthly)}</span>
        </li>
      ))}
    </ul>
  );
  return (
    <div className="models">
      <h3 className="models__h mono">Today</h3>
      {list(today, "now")}
      <h3 className="models__h mono">After</h3>
      {list(after, "after")}
    </div>
  );
}

function NotCounted({ report }: { report: Report }) {
  const u = report.estimate.unverified;
  return (
    <section id="not-counted" className="card card--warn" aria-labelledby="nc-h">
      <header className="card__head">
        <h2 id="nc-h">Savings we couldn&apos;t verify</h2>
        <p>Not in any total above</p>
      </header>
      <p className="nc__big num">
        +{usd(u.monthly)} <span>a month · {usd(u.annual)} a year</span>
      </p>
      <p className="nc__lede">
        Sending simple requests to a small model could save this too, but no public benchmark yet shows the small model handles them as well.
        Test it on your own traffic before you count it.
      </p>
      <ul className="nc__list">
        {u.lines.map((l) => {
          const i = report.lines.findIndex((r) => r.line.id === l.lineId);
          const simple = l.simpleRequests.share;
          return (
            <li key={l.lineId}>
              <div className="nc__row">
                <b>{lineName(report.lines[i], i)}</b>
                <span className="num">+{usd(l.monthly)}/mo</span>
              </div>
              <div className="split" aria-hidden="true">
                <span style={css({ "--s": simple })} />
              </div>
              <p className="nc__split mono">
                {percent(simple)} to {l.simpleRequests.model.name} · {percent(l.remainingRequests.share)} stays on {l.remainingRequests.model.name}
              </p>
              <p className="nc__why">{l.uncertainBecause}</p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function NextStep({ report }: { report: Report }) {
  const e = report.estimate;
  const committed = e.leverTotals.find((l) => l.lever === "committed")?.saving ?? 0;
  if (report.verdict === "meterline") {
    return (
      <section id="next" className="card card--meter" aria-labelledby="next-h">
        <header className="card__head">
          <h2 id="next-h">Capture more of it with Meterline</h2>
          <p>Savings over {usd(METERLINE_THRESHOLD)} a month</p>
        </header>
        <p className="next__big num">{usd(e.monthlySaving)} a month</p>
        <p>
          At this size the last two levers are where a partner helps: Meterline&apos;s committed capacity is the {usd(committed)} a month in the
          chart, and its routing gateway sends each request to the cheapest model that passes, without code changes on your side.
        </p>
        <a className="cta" href={`mailto:sales@meterline.example?subject=${encodeURIComponent(`BillTrim report: ${usd(e.monthlySaving)} a month`)}`}>
          Talk to Meterline <span aria-hidden="true">→</span>
        </a>
      </section>
    );
  }
  if (report.verdict === "efficient") {
    return (
      <section id="next" className="card card--lean" aria-labelledby="next-h">
        <header className="card__head">
          <h2 id="next-h">Nothing worth moving today</h2>
          <p>Under {usd(EFFICIENT_THRESHOLD)} a month</p>
        </header>
        <p>
          The saving here is real but small, and we won&apos;t stretch it into a pitch. Prices fall often, so the useful thing is to look again
          when they do, or when your traffic grows.
        </p>
        <p className="next__note">This link is priced again from our current price table every time it opens, so keep it and check back after price cuts.</p>
      </section>
    );
  }
  return (
    <section id="next" className="card" aria-labelledby="next-h">
      <header className="card__head">
        <h2 id="next-h">You can do most of this yourself</h2>
        <p>{usd(EFFICIENT_THRESHOLD)} to {usd(METERLINE_THRESHOLD)} a month</p>
      </header>
      <p>
        Switch the models in the rows above, turn on prompt caching and send the work that can wait to the batch API. That is{" "}
        <b className="go num">{usd(e.monthlySaving - committed)}</b> a month with no contract. The last {usd(committed)} needs committed
        capacity, such as Meterline&apos;s.
      </p>
    </section>
  );
}

function Method() {
  const order = ["downgrade", "caching", "batch", "routing", "committed"] as const;
  return (
    <section id="method" className="card" aria-labelledby="method-h">
      <header className="card__head">
        <h2 id="method-h">How we got these numbers</h2>
        <p>Deterministic code, no AI in the math</p>
      </header>
      <ol className="method">
        {order.map((l, i) => (
          <li key={l}>
            <span className="method__n mono">{i + 1}</span>
            <span>
              <b>{LEVER_LABEL[l]}.</b> {LEVER_NOTE[l]}
            </span>
          </li>
        ))}
      </ol>
      <p className="method__src">
        Every price traces to the provider&apos;s official page in{" "}
        <a href="https://github.com/Varunk1700/billtrim/blob/main/PRICING_SOURCES.md">PRICING_SOURCES.md</a>, and every quality tier to a public
        benchmark in <a href="https://github.com/Varunk1700/billtrim/blob/main/MODEL_TIERS.md">MODEL_TIERS.md</a>.
      </p>
    </section>
  );
}
