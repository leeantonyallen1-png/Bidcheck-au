import type { Metadata } from "next";
import { AccountApp } from "@/components/account-app";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";

export const metadata: Metadata = {
  title: "Account — BidCheck AU",
  description: "Sign in to BidCheck AU, save a reusable company profile, and manage weekly WA tender alerts.",
  robots: { index: false, follow: false },
  alternates: { canonical: "https://bidcheck.au/account" },
};

export default function AccountPage() {
  return (
    <div className="site-shell">
      <SiteHeader />
      <AccountApp />
      <SiteFooter />
    </div>
  );
}
