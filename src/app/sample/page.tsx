import type { Metadata } from "next";
import { ReportApp } from "@/components/report-app";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { analyseSample } from "@/lib/analyse";
import { DEFAULT_PROFILE } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SAMPLE_TITLE = "Free Sample WA Council RFT Report — BidCheck AU";
const SAMPLE_DESCRIPTION =
  "Free sample BidCheck AU report on a fictional City of Wattlebank council RFT. Go/No-Go score, compliance matrix and red flags. No login.";

export const metadata: Metadata = {
  title: SAMPLE_TITLE,
  description: SAMPLE_DESCRIPTION,
  alternates: { canonical: "https://bidcheck.au/sample" },
  openGraph: {
    title: SAMPLE_TITLE,
    description: SAMPLE_DESCRIPTION,
    url: "https://bidcheck.au/sample",
    images: [{ url: "/og.jpg", width: 1200, height: 630, type: "image/jpeg" }],
  },
  twitter: {
    card: "summary_large_image",
    title: SAMPLE_TITLE,
    description: SAMPLE_DESCRIPTION,
  },
};

const SAMPLE_PROFILE_GATE = `(function(){document.documentElement.removeAttribute("data-sample-ready");})();`;

export default async function SamplePage() {
  const report = await analyseSample(DEFAULT_PROFILE);
  return (
    <div className="site-shell">
      <script dangerouslySetInnerHTML={{ __html: SAMPLE_PROFILE_GATE }} />
      <SiteHeader />
      <div className="sample-score-shimmer wrap" role="status" aria-live="polite">
        <div className="card">
          <p className="eyebrow">Free sample</p>
          <p className="report-tender-title">Free sample WA council RFT report</p>
          <p className="muted">Checking the company profile saved on this device before showing the score.</p>
          <div className="sample-shimmer-bar" />
          <div className="sample-shimmer-bar short" />
        </div>
      </div>
      <div className="sample-report-body">
        <ReportApp initialReport={report} sampleLanding />
      </div>
      <SiteFooter />
    </div>
  );
}
