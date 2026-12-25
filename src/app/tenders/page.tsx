import type { Metadata } from "next";
import { TendersApp } from "@/components/tenders-app";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";

export const metadata: Metadata = {
  title: "My Tenders — BidCheck AU",
  description: "Saved BidCheck AU tender briefs, checklist progress, and addendum re-assessments.",
  robots: { index: false, follow: false },
  alternates: { canonical: "https://bidcheck.au/tenders" },
};

export default function TendersPage() {
  return (
    <div className="site-shell">
      <SiteHeader />
      <TendersApp />
      <SiteFooter />
    </div>
  );
}
