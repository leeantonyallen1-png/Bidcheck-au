import { ReportApp } from "@/components/report-app";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";

export default function ReportPage() {
  return (
    <div className="site-shell">
      <SiteHeader />
      <ReportApp />
      <SiteFooter />
    </div>
  );
}
