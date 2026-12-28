import type { Metadata } from "next";
import { Suspense } from "react";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import { AnalyticsTracker } from "@/components/AnalyticsTracker";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
});

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-jakarta",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://bidcheck.au"),
  title: "BidCheck AU | WA RFT compliance check before you price",
  description:
    "Upload any WA or Australian RFT PDF and get a Go/No-Go scorecard, mandatory compliance matrix, returnable schedules tracker, and commercial red flags in minutes.",
  alternates: {
    canonical: "https://bidcheck.au/",
  },
  openGraph: {
    title: "BidCheck AU | WA RFT compliance check before you price",
    url: "https://bidcheck.au/",
    description:
      "Upload any WA or Australian RFT PDF and get a Go/No-Go scorecard, mandatory compliance matrix, returnable schedules tracker, and commercial red flags in minutes.",
    images: [{ url: "/og.jpg", width: 1200, height: 630, type: "image/jpeg" }],
  },
  twitter: {
    card: "summary_large_image",
  },
  verification: {
    google: "PIDdHkM0PT7mghjAfZC14LLPes4-WRNWAMBGsxtbe74",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en-AU">
      <body className={`${inter.variable} ${jakarta.variable}`}>
        <Suspense fallback={null}>
          <AnalyticsTracker />
        </Suspense>
        {children}
      </body>
    </html>
  );
}
