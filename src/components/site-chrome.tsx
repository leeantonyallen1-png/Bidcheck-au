import Link from "next/link";
import { AccountNav } from "@/components/account-nav";
import { BidCheckLogo } from "@/components/bidcheck-logo";

export function SiteHeader() {
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link href="/" className="brand" aria-label="BidCheck AU home">
          <BidCheckLogo />
        </Link>
        <nav className="top-links">
          <Link href="/challenge">Challenge</Link>
          <Link href="/#workspace">Analyse RFT</Link>
          <Link href="/#pricing">Pricing</Link>
          <AccountNav />
          <span className="status-pill">
            <i aria-hidden="true" />
            WA & AU RFTs · PDFs never stored
          </span>
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="footer">
      <div className="wrap footer-inner">
        <BidCheckLogo captionHref="https://anaxabids.com.au" />
        <p>
          BidCheck AU by{" "}
          <a href="https://anaxabids.com.au" target="_blank" rel="noopener noreferrer">
            Anaxa
          </a>
          . Decision support for Australian and Western Australian trade, civil, electrical,
          earthmoving and engineering estimators. Not legal advice.
        </p>
        <p>
          Support:{" "}
          <a href="mailto:support@bidcheck.au">support@bidcheck.au</a>
        </p>
        <p>No GST charged — not currently registered for GST · ABN 32 699 029 591</p>
        <p className="footer-links">
          <Link href="/challenge">Tender Risk Challenge</Link>
          <Link href="/sample">Free Sample</Link>
          <Link href="/wa-rft-compliance-checklist">WA RFT Checklist</Link>
          <Link href="/help">Help</Link>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
        </p>
      </div>
    </footer>
  );
}
