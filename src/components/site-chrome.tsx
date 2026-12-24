import Link from "next/link";
import { BidCheckLogo } from "@/components/bidcheck-logo";

export function SiteHeader() {
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link href="/" className="brand" aria-label="BidCheck AU home">
          <BidCheckLogo />
        </Link>
        <nav className="top-links">
          <Link href="/#workspace">Analyse RFT</Link>
          <Link href="/#pricing">Pricing</Link>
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
        <BidCheckLogo />
        <p>
          BidCheck AU by Anaxa. Decision support for Australian and Western Australian trade, civil,
          electrical, earthmoving and engineering estimators. Not legal advice.
        </p>
      </div>
    </footer>
  );
}
