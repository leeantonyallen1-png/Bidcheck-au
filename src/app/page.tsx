import type { Metadata } from "next";
import { HomeApp } from "@/components/home-app";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";

const HOME_TITLE = "BidCheck AU | Check a WA tender before you price it";
const HOME_DESCRIPTION =
  "A missed tender requirement can waste estimating days or make a bid non-conforming. Try the free Tender Risk Challenge, then check a real WA or Australian RFT before you price it.";

export const metadata: Metadata = {
  title: HOME_TITLE,
  description: HOME_DESCRIPTION,
  alternates: { canonical: "https://bidcheck.au/" },
  openGraph: {
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    url: "https://bidcheck.au/",
    images: [{ url: "/og.jpg", width: 1200, height: 630, type: "image/jpeg" }],
  },
};

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": "https://bidcheck.au/#organization",
      name: "Anaxa",
      legalName: "A.C.N. 699 029 591 PTY LTD",
      taxID: "ABN 32 699 029 591",
      url: "https://anaxabids.com.au",
      email: "support@bidcheck.au",
      founder: { "@type": "Person", name: "Vicky Allen", jobTitle: "Founder" },
    },
    {
      "@type": "SoftwareApplication",
      name: "BidCheck AU",
      url: "https://bidcheck.au",
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      areaServed: ["Western Australia", "Australia"],
      offers: [
        {
          "@type": "Offer",
          name: "Single Tender Analysis",
          price: "79",
          priceCurrency: "AUD",
        },
        {
          "@type": "Offer",
          name: "Unlimited Monthly Plan",
          price: "99",
          priceCurrency: "AUD",
        },
      ],
      publisher: { "@id": "https://bidcheck.au/#organization" },
      provider: { "@id": "https://bidcheck.au/#organization" },
    },
  ],
};

export default function HomePage() {
  return (
    <div className="site-shell">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <SiteHeader />
      <HomeApp />
      <SiteFooter />
    </div>
  );
}
