import Link from "next/link";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";

export default function BillingCancelPage() {
  return (
    <div className="site-shell">
      <SiteHeader />
      <div className="wrap report">
        <div className="card">
          <h2>Checkout cancelled</h2>
          <p className="muted">No payment was taken. The sample WA council RFT remains free to run.</p>
          <Link className="btn btn-primary" href="/">
            Back to BidCheck AU
          </Link>
        </div>
      </div>
      <SiteFooter />
    </div>
  );
}
