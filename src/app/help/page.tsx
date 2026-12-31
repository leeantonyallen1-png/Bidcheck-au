import type { Metadata } from "next";
import Link from "next/link";
import { HelpSupportForm } from "@/components/help-support-form";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";

const TITLE = "Help — BidCheck AU";
const DESCRIPTION = "How BidCheck AU restore, deletion, supported files and support work.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "https://bidcheck.au/help" },
};

export default function HelpPage() {
  return (
    <div className="site-shell">
      <SiteHeader />
      <article className="wrap legal">
        <p className="eyebrow">BidCheck AU</p>
        <h1>Help</h1>
        <p>BidCheck is a second check for estimators. It does not replace reading the tender documents.</p>
        <h2>First scan</h2>
        <ol>
          <li>Try the free <Link href="/challenge">Tender Risk Challenge</Link>. No sign-up.</li>
          <li>Upload up to 12 text PDFs, 50 MB combined, including addenda.</li>
          <li>Confirm the issuer permits external AI processing if you want the paid briefing.</li>
          <li>Check every citation against the original PDF and the buyer portal before you price or lodge.</li>
        </ol>
        <h2>Refunds</h2>
        <p>
          The <Link href="/terms">Terms</Link> do not set out a separate refund schedule. Monthly plans can be cancelled
          in the Stripe Billing Portal, and cancellation takes effect at the end of the current billing period.
          For a payment question, email support. That is a human escalation.
        </p>
        <h2>Restore access</h2>
        <p>
          Restore a single tender or monthly plan with the checkout email and the Stripe receipt, checkout session or payment reference.
          A used single-tender credit cannot be reused.
        </p>
        <h2>Data deletion</h2>
        <p>
          Uploaded PDFs are processed in memory and are not stored. Signed-in users can delete a saved tender from My Tenders,
          or delete the account from Account. Browser reports stay on the device until local storage is cleared.
        </p>
        <h2>Supported files</h2>
        <p>Text-based PDF only. Scanned image PDFs without extractable text are rejected. Up to 12 PDFs and 50 MB in one pack.</p>
        <h2>Support</h2>
        <p>
          Email <a href="mailto:support@bidcheck.au">support@bidcheck.au</a> for exceptions. Support email is handled by a person.
        </p>
        <HelpSupportForm />
        <p>No GST charged — not currently registered for GST · ABN 32 699 029 591</p>
      </article>
      <SiteFooter />
    </div>
  );
}
