import type { Metadata } from "next";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";

const TERMS_TITLE = "Terms of Service — BidCheck AU";
const TERMS_DESCRIPTION =
  "Terms of Service for BidCheck AU, a tender-screening and estimator decision-support tool operated by A.C.N. 699 029 591 PTY LTD.";

export const metadata: Metadata = {
  title: TERMS_TITLE,
  description: TERMS_DESCRIPTION,
  alternates: { canonical: "https://bidcheck.au/terms" },
  openGraph: {
    title: TERMS_TITLE,
    description: TERMS_DESCRIPTION,
    url: "https://bidcheck.au/terms",
    images: [{ url: "/og.jpg", width: 1200, height: 630, type: "image/jpeg" }],
  },
};

export default function TermsPage() {
  return (
    <div className="site-shell">
      <SiteHeader />
      <article className="wrap legal">
        <p className="eyebrow">BidCheck AU</p>
        <h1>Terms of Service</h1>
        <p>
          These terms apply to BidCheck AU, operated by <strong>A.C.N. 699 029 591 PTY LTD</strong> (ABN 32 699
          029 591).
        </p>
        <h2>Decision support only</h2>
        <p>
          BidCheck AU is a tender-screening and estimator decision-support tool. It is not legal, engineering,
          or financial advice. Estimators remain responsible for verifying all tender requirements, addenda, and
          contract clauses against the official RFT documents before lodgement.
        </p>
        <h2>Pricing</h2>
        <p>
          Pricing is in AUD with no GST charged. Anaxa / A.C.N. 699 029 591 PTY LTD is not currently registered
          for GST.
        </p>
        <h2>Monthly plans</h2>
        <p>
          Monthly plans can be cancelled anytime via the Stripe Billing Portal. Cancellation takes effect at the
          end of the current billing period.
        </p>
        <h2>Governing law</h2>
        <p>These terms are governed by the laws of Western Australia.</p>
        <h2>Contact</h2>
        <p>
          Questions about these terms can be sent to{" "}
          <a href="mailto:support@bidcheck.au">support@bidcheck.au</a>.
        </p>
      </article>
      <SiteFooter />
    </div>
  );
}
