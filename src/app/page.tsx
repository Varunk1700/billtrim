import type { Viewport } from "next";
import Link from "next/link";
import { CHECKED, MODELS } from "@/lib/pricing/catalog";
import { EXAMPLE } from "@/lib/report/example";
import { buildReport } from "@/lib/report/report";
import { encodeWorkload } from "@/lib/report/share";
import { PROVIDERS } from "@/lib/workload/schema";
import { day, percent, usd } from "./ui/format";
import GridField from "./ui/grid-field";
import { LEVER_LABEL, LEVER_NOTE } from "./ui/labels";
import Intro from "./ui/intro";
import "./ui/landing.css";

export const viewport: Viewport = { themeColor: "#f5f3ee" };

const FAQ: { q: string; a: string }[] = [
  {
    q: "Is my data stored?",
    a: "Your draft stays in this browser's local storage, so a reload doesn't lose it. A report link carries the workload itself in its URL (models, volumes, task types), so anyone you send it to sees those numbers. It never holds an email or a company name, and nothing else is stored.",
  },
  {
    q: "How accurate is this?",
    a: `As accurate as the providers' published list prices, checked ${day(CHECKED)}, and the numbers you enter. It is not your invoice: negotiated discounts, free tiers and taxes aren't included. A cheaper model is suggested only when it meets your quality bar and, where a benchmark covers your task, scores within 10 points of your current model. Routing savings no benchmark backs are shown apart and left out of the total.`,
  },
  {
    q: "Do you see my prompts?",
    a: "No. BillTrim asks for counts: requests a month, average prompt and response length, task type and how much of each prompt repeats. It never asks for prompt text.",
  },
  {
    q: "What is the 20% committed-capacity line?",
    a: "Meterline sells committed-use capacity below list price. We assume a flat 20% off and apply it last, after every other lever, and show it as its own line so you can leave it out.",
  },
  {
    q: "Why is it free?",
    a: "Teams with large, inefficient LLM bills are who Meterline sells to. Reports saving over $1,000 a month get an offer of a call; nobody else is contacted, and there is no account to make.",
  },
];

const LINES = [
  "Most teams pick one model at launch and send it every request, even the easy ones.",
  "BillTrim prices each of your workloads against 5 levers and shows what is left.",
]

const at = (i: number) => ({ "--i": i }) as React.CSSProperties;

export default function Home() {
  const example = buildReport(EXAMPLE);
  const e = example.estimate;
  const exampleHref = `/r/${encodeWorkload(EXAMPLE)}`;

  return (
    <div className="land">
      <a className="skip" href="#pitch-cta">
        Skip to Price my workload
      </a>
      <Intro
        figures={{
          today: Math.round(e.currentMonthly),
          saving: Math.round(e.currentMonthly) - Math.round(e.optimisedMonthly),
          trimmed: Math.round(e.optimisedMonthly),
          cut: percent(example.savingShare),
        }}
      />

      <GridField />

      <header className="land__top wrap">
        <Link className="mark" href="/" aria-label="BillTrim home">
          <span className="mark__glyph" aria-hidden="true" />
          BillTrim
        </Link>
        <nav aria-label="Main" className="land__nav">
          <a href="#levers">How it prices</a>
          <a href="#faq">FAQ</a>
        </nav>
      </header>

      <main>
        <section className="pitch wrap" aria-labelledby="pitch-title">
          <div>
            <h1 id="pitch-title" className="pitch__h display">
              <span className="pl" style={at(0)}>
                Your LLM bill,
              </span>{" "}
              <span className="pl" style={at(1)}>
                <span className="cut" data-text="trimmed.">
                  trimmed.
                  <span className="cut__blade" aria-hidden="true" />
                </span>
              </span>
            </h1>
            <p className="pitch__p">
              {LINES.map((l, i) => (
                <span key={i} className="pl" style={at(2 + i)}>
                  {l}{" "}
                </span>
              ))}
            </p>
            <div className="pitch__cta pl" style={at(4)}>
              <Link id="pitch-cta" className="cta" href="/plan">
                Price my workload
                <span aria-hidden="true">→</span>
              </Link>
              <a className="cta-2" href="#levers">
                See how it prices
              </a>
            </div>
            <ul className="pitch__facts pl" style={at(5)}>
              <li>
                <strong>{PROVIDERS.length}</strong> providers
              </li>
              <li>
                <strong>{MODELS.length}</strong> models
              </li>
              <li>
                prices checked <strong>{day(CHECKED)}</strong>
              </li>
              <li>no sign-up</li>
            </ul>
          </div>

          <figure className="frame pl" style={at(3)} aria-label={`Example report: ${usd(e.monthlySaving)} a month saved on a ${usd(e.currentMonthly)} bill`}>
            <div className="frame__bar" aria-hidden="true">
              <span className="frame__dots">
                <i />
                <i />
                <i />
              </span>
              <span className="frame__url">billtrim / report / example</span>
            </div>
            <div className="frame__head">
              <div>
                <p className="frame__label">Saved a month</p>
                <p className="frame__big num">{usd(e.monthlySaving)}</p>
              </div>
              <p className="frame__sum num">
                <s>{usd(e.currentMonthly)}</s> → {usd(e.optimisedMonthly)}
                <br />
                {percent(example.savingShare)} off · {usd(e.annualSaving)} a year
              </p>
            </div>
            <div className="frame__bars" aria-hidden="true">
              <div className="frame__bar-row">
                Today
                <span className="frame__track">
                  <span style={{ "--w": 1 } as React.CSSProperties} />
                </span>
              </div>
              <div className="frame__bar-row">
                Trimmed
                <span className="frame__track frame__track--after">
                  <span style={{ "--w": e.currentMonthly > 0 ? e.optimisedMonthly / e.currentMonthly : 0 } as React.CSSProperties} />
                </span>
              </div>
            </div>
            <table>
              <thead>
                <tr>
                  <th scope="col">Workload</th>
                  <th scope="col">Move to</th>
                  <th scope="col" className="num">
                    Saved
                  </th>
                </tr>
              </thead>
              <tbody>
                {example.lines.map(({ line, result }) =>
                  result.status === "ok" ? (
                    <tr key={line.id}>
                      <td>
                        {line.label}
                        <small>{result.currentModel.name}</small>
                      </td>
                      <td>{result.finalModel.id === result.currentModel.id ? "Same model" : result.finalModel.name}</td>
                      <td className="num go">{usd(result.currentMonthly - result.optimisedMonthly)}</td>
                    </tr>
                  ) : null,
                )}
              </tbody>
            </table>
            <Link className="frame__link" href={exampleHref}>
              Open the full example report
              <span aria-hidden="true">→</span>
            </Link>
          </figure>
        </section>

        <section id="levers" className="levers wrap" aria-labelledby="levers-title">
          <div className="levers__head">
            <h2 id="levers-title" className="display">
              Five levers, applied in order
            </h2>
            <p>
              Each lever is priced on what the one before it left, so no saving is counted twice. On the example
              workload above, this is what each one took off a month.
            </p>
          </div>
          <ol>
            {e.leverTotals.map((t, i) => (
              <li key={t.lever} className="lever">
                <span className="lever__n">0{i + 1}</span>
                <h3>{LEVER_LABEL[t.lever]}</h3>
                <p>{LEVER_NOTE[t.lever]}</p>
                <span className="lever__v num">
                  {t.saving > 0 ? `−${usd(t.saving)}` : usd(0)}
                  <small>a month</small>
                </span>
              </li>
            ))}
          </ol>
          <div className="levers__total">
            <span>Example total</span>
            <strong className="num">−{usd(e.monthlySaving)} a month</strong>
          </div>
        </section>

        <section id="faq" className="faq wrap" aria-labelledby="faq-title">
          <h2 id="faq-title" className="display">
            Questions before you start
          </h2>
          <div className="faq__list">
            {FAQ.map((f) => (
              <details key={f.q} className="faq__item">
                <summary>{f.q}</summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <footer className="wrap land__foot">
        <span>BillTrim estimates from providers&apos; published list prices. Not affiliated with any model provider.</span>
        <a href="https://github.com/Varunk1700/billtrim">Source on GitHub</a>
      </footer>
    </div>
  );
}
