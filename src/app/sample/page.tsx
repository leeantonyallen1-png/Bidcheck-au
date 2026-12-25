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

export default async function SamplePage() {
  const report = await analyseSample(DEFAULT_PROFILE);
  return (
    <div className="site-shell">
      <SiteHeader />
      <ReportApp initialReport={report} sampleLanding />
      <SiteFooter />
    </div>
  );
}
