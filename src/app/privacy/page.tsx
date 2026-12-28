import type { Metadata } from "next";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";

const PRIVACY_TITLE = "Privacy Policy — BidCheck AU";
const PRIVACY_DESCRIPTION =
  "How BidCheck AU, operated by Anaxa, handles tender PDFs, AI briefing notes, local browser storage, and Stripe payments.";

export const metadata: Metadata = {
  title: PRIVACY_TITLE,
  description: PRIVACY_DESCRIPTION,
  alternates: { canonical: "https://bidcheck.au/privacy" },
  openGraph: {
    title: PRIVACY_TITLE,
    description: PRIVACY_DESCRIPTION,
    url: "https://bidcheck.au/privacy",
    images: [{ url: "/og.jpg", width: 1200, height: 630, type: "image/jpeg" }],
  },
};

export default function PrivacyPage() {
  return (
    <div className="site-shell">
      <SiteHeader />
      <article className="wrap legal">
        <p className="eyebrow">BidCheck AU</p>
        <h1>Privacy Policy</h1>
        <p>
          BidCheck AU is operated by <strong>Anaxa</strong>, the registered business name of{" "}
          <strong>A.C.N. 699 029 591 PTY LTD</strong>, ABN 32 699 029 591, Perth, Western Australia.
        </p>
        <h2>Tender PDFs</h2>
        <p>
          Uploaded RFT PDFs are processed strictly in memory for analysis and are never stored on our servers.
          We do not keep a copy of the tender file after the analysis response is returned.
          If you start checkout from a locked preview, the browser may keep that pending pack in IndexedDB on your device so the same files can be analysed after payment. That copy stays in your browser and is not uploaded to our servers until you continue.
        </p>
        <h2>AI briefing notes</h2>
        <p>
          When AI analysis is active, extracted tender text is sent over TLS to Anthropic&apos;s API solely to
          generate Estimator Briefing Notes. Under Anthropic&apos;s commercial API terms, that text is not used
          to train models.
        </p>
        <h2>Browser storage</h2>
        <p>
          BidCheck AU uses browser <code>localStorage</code> to hold recent reports and checklist progress
          locally on your device. That information stays in your browser unless you clear it.
        </p>
        <h2>Saved account data</h2>
        <p>
          If you sign in, BidCheck AU stores your email, Stripe customer reference, company profile, alert preferences,
          and structured tender briefs in PostgreSQL. Raw RFT PDFs are processed in memory and never stored. Only your
          structured tender briefs and checklist progress are saved until you delete them. You can delete a tender or
          the whole account from My Tenders or Account.
        </p>
        <h2>Payments</h2>
        <p>
          Stripe processes payments securely. BidCheck AU never sees or stores card numbers.
        </p>
        <h2>Anonymous analytics</h2>
        <p>
          BidCheck AU records anonymous, cookieless aggregate pageview, UTM referral, and button-click counts in its own database, with no cookies, no IP logging, and no third-party advertising trackers.
        </p>
        <h2>Contact</h2>
        <p>
          For any privacy enquiry, email{" "}
          <a href="mailto:support@bidcheck.au">support@bidcheck.au</a>.
        </p>
      </article>
      <SiteFooter />
    </div>
  );
}
