import Link from "next/link";
import "../../ui/landing.css";

export default function ReportNotFound() {
  return (
    <div className="land">
      <main className="pitch wrap">
        <p className="pitch__eyebrow mono">Report not found</p>
        <h1 className="pitch__h display" style={{ fontSize: "clamp(44px, 7vw, 96px)" }}>
          This link doesn&apos;t hold a workload we can read.
        </h1>
        <p className="pitch__p">It may have been cut short when it was copied. Price the workload again and you will get a fresh link.</p>
        <div className="pitch__cta">
          <Link className="cta" href="/plan">
            Price a workload <span aria-hidden="true">→</span>
          </Link>
        </div>
      </main>
    </div>
  );
}
