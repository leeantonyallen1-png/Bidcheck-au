import type { Metadata } from "next";
import { ChallengeApp } from "@/components/challenge-app";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";

const TITLE = "Free Tender Risk Challenge — BidCheck AU";
const DESCRIPTION =
  "Read a fictional WA tender pack, change the sample business profile, and see which requirements, gaps and commercial risks a second check would catch. No sign-up.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "https://bidcheck.au/challenge" },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: "https://bidcheck.au/challenge",
    images: [{ url: "/og.jpg", width: 1200, height: 630, type: "image/jpeg" }],
  },
};

export default async function ChallengePage({
  searchParams,
}: {
  searchParams: Promise<{ pack?: string }>;
}) {
  const params = await searchParams;
  return (
    <div className="site-shell">
      <SiteHeader />
      <ChallengeApp initialPack={params.pack} />
      <SiteFooter />
    </div>
  );
}
