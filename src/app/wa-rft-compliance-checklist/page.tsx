import type { Metadata } from "next";
import Link from "next/link";
import {
  ClipboardList,
  Clock3,
  FileStack,
  FileWarning,
  MapPin,
  Shield,
} from "lucide-react";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";

const PAGE_TITLE = "WA RFT Compliance Checklist: Council Tenders | BidCheck AU";
const PAGE_DESCRIPTION =
  "A practical WA RFT compliance checklist for subcontractors: returnable schedules, mandatory briefings, addenda, insurance limits and lodgement. Free sample.";
const PAGE_URL = "https://bidcheck.au/wa-rft-compliance-checklist";
const OG_DESCRIPTION =
  "Six compliance traps that can knock a WA subcontractor tender out before price is compared, with a free fictional City of Wattlebank sample report.";
const PUBLISH_DATE = "2026-12-25";

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  robots: { index: true, follow: true },
  alternates: { canonical: PAGE_URL },
  openGraph: {
    type: "article",
    siteName: "BidCheck AU",
    locale: "en_AU",
    title: PAGE_TITLE,
    description: OG_DESCRIPTION,
    url: PAGE_URL,
    images: [
      {
        url: "https://bidcheck.au/og.jpg",
        type: "image/jpeg",
        width: 1200,
        height: 630,
        alt: "BidCheck AU by Anaxa",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: PAGE_TITLE,
    description: OG_DESCRIPTION,
    images: [{ url: "https://bidcheck.au/og.jpg", alt: "BidCheck AU by Anaxa" }],
  },
};

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": "https://bidcheck.au/#organization",
      name: "BidCheck AU",
      url: "https://bidcheck.au/",
      email: "support@bidcheck.au",
      logo: "https://bidcheck.au/og.jpg",
      parentOrganization: {
        "@type": "Organization",
        "@id": "https://anaxabids.com.au/#organization",
        name: "Anaxa",
        legalName: "A.C.N. 699 029 591 PTY LTD",
        url: "https://anaxabids.com.au/",
        identifier: [
          { "@type": "PropertyValue", propertyID: "ABN", value: "32 699 029 591" },
          { "@type": "PropertyValue", propertyID: "ACN", value: "699 029 591" },
        ],
        address: {
          "@type": "PostalAddress",
          addressLocality: "Perth",
          addressRegion: "WA",
          postalCode: "6149",
          addressCountry: "AU",
        },
      },
    },
    {
      "@type": "Article",
      "@id": "https://bidcheck.au/wa-rft-compliance-checklist#article",
      headline: "WA RFT compliance checklist for council and government tenders",
      description:
        "A practical checklist of the compliance traps that can set a WA subcontractor tender aside before price is compared: returnable schedules, mandatory briefings, addenda, insurance limits, departures and lodgement.",
      url: PAGE_URL,
      mainEntityOfPage: { "@id": "https://bidcheck.au/wa-rft-compliance-checklist#webpage" },
      image: "https://bidcheck.au/og.jpg",
      inLanguage: "en-AU",
      datePublished: PUBLISH_DATE,
      dateModified: PUBLISH_DATE,
      author: { "@id": "https://bidcheck.au/#organization" },
      publisher: { "@id": "https://bidcheck.au/#organization" },
      about: [
        "RFT compliance",
        "WA council tenders",
        "Tenders WA returnable schedules",
        "WALGA Preferred Supplier Program",
      ],
      spatialCoverage: { "@type": "State", name: "Western Australia" },
    },
    {
      "@type": "WebPage",
      "@id": "https://bidcheck.au/wa-rft-compliance-checklist#webpage",
      url: PAGE_URL,
      name: PAGE_TITLE,
      inLanguage: "en-AU",
      breadcrumb: { "@id": "https://bidcheck.au/wa-rft-compliance-checklist#breadcrumb" },
    },
    {
      "@type": "BreadcrumbList",
      "@id": "https://bidcheck.au/wa-rft-compliance-checklist#breadcrumb",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "BidCheck AU", item: "https://bidcheck.au/" },
        {
          "@type": "ListItem",
          position: 2,
          name: "WA RFT compliance checklist",
          item: PAGE_URL,
        },
      ],
    },
    {
      "@type": "FAQPage",
      "@id": "https://bidcheck.au/wa-rft-compliance-checklist#faq",
      mainEntity: [
        {
          "@type": "Question",
          name: "What is a returnable schedule?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "A returnable schedule is a form or document the RFT asks you to complete and lodge with your tender, such as the form of tender, pricing schedule, respondent information, insurance certificates, experience and referees, or declarations. If a required returnable is missing, the tender can be treated as non-conforming regardless of price.",
          },
        },
        {
          "@type": "Question",
          name: "What happens if I miss a mandatory site briefing?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Where an RFT makes a briefing or site visit mandatory, not attending can make the tender non-conforming. Check the conditions of tendering for the rule, diary the date and time in the stated timezone, and keep the sign-in or attendance evidence.",
          },
        },
        {
          "@type": "Question",
          name: "Do I need to acknowledge addenda?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Many RFTs require tenderers to acknowledge each addendum, sometimes on a schedule or in the form of tender, and addenda can change prices, dates or requirements. Check the tender portal for every addendum issued before you lodge, and confirm your submission reflects the latest version.",
          },
        },
        {
          "@type": "Question",
          name: "Does BidCheck AU guarantee my tender is compliant?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "No. BidCheck AU is a decision aid for estimators. It does not replace a full commercial and legal review, and it is not legal advice. Always verify every extracted date, insurance threshold and returnable against the original RFT before lodging.",
          },
        },
        {
          "@type": "Question",
          name: "Does BidCheck AU or Anaxa give WALGA preferred supplier status?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "No. WALGA preferred supplier status is decided through WALGA's own Preferred Supplier Program process. BidCheck AU can help you check an RFT for compliance requirements, but it does not grant or influence WALGA status.",
          },
        },
        {
          "@type": "Question",
          name: "How much does BidCheck AU cost?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "A single tender analysis is A$79 and unlimited monthly analyses are A$99/mo. Prices are in AUD and no GST is charged. The City of Wattlebank sample report is free and needs no login.",
          },
        },
        {
          "@type": "Question",
          name: "Are uploaded tender PDFs stored?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "BidCheck AU processes uploaded tender PDFs in memory and does not store them. See the BidCheck AU privacy policy for details.",
          },
        },
      ],
    },
  ],
};

const traps = [
  {
    icon: ClipboardList,
    title: "1. Missed returnable schedules",
    body: "Returnable schedules are the forms and documents the RFT asks you to complete and lodge. For tenders listed on Tenders WA, look for the returnable schedules in the request documents and the conditions of tendering, and download the full pack, including any addenda, before you start. A pricing schedule that is perfect doesn't help if the respondent information, insurance certificates or a declaration is missing.",
    checks: [
      "List every schedule the RFT marks as required, and note the page it appears on.",
      "Confirm each one is completed, signed where required, and attached in the format asked for.",
      "Watch for schedules that look optional but ask for something mandatory elsewhere in the RFT.",
      "Allow production time for schedules, not just pricing time.",
    ],
  },
  {
    icon: MapPin,
    title: "2. Mandatory site briefings",
    body: "Some RFTs require attendance at a site briefing or inspection. Where attendance is mandatory, missing it can make the tender non-conforming.",
    checks: [
      "Is the briefing mandatory, recommended or optional? Read the exact wording.",
      "Diary the date, time and location, in the timezone the RFT states (usually AWST for WA tenders).",
      "Check whether attendees must register beforehand or sign in on the day.",
      "Keep the attendance evidence with the tender file.",
    ],
  },
  {
    icon: FileStack,
    title: "3. Addenda sign-off",
    body: "Addenda can change the closing date, the scope, the pricing schedule or the contract conditions. Many RFTs ask tenderers to acknowledge each addendum.",
    checks: [
      "Check the portal or issuing channel for every addendum before you lodge.",
      "Confirm whether acknowledgement is required, and on which form.",
      "Make sure your pricing and schedules reflect the latest addendum, not the original document.",
      "Re-check dates, because an addendum can move the closing time.",
    ],
  },
  {
    icon: Shield,
    title: "4. Insurance limit gaps",
    body: "RFTs commonly set minimum insurance levels, such as public liability, workers compensation and, where design responsibility applies, professional indemnity.",
    checks: [
      "Write down each required insurance and its minimum limit.",
      "Compare against current certificates of currency, not last year's policy.",
      "Check whether cover must be in place at lodgement or before contract award.",
      "If you rely on a nominated subcontractor for part of the work, check whose insurance and licences the RFT expects to see.",
    ],
  },
  {
    icon: FileWarning,
    title: "5. Unconformed departures",
    body: "If you want to change or qualify a condition of contract, the RFT usually tells you how to do it, often through a departures schedule. A qualification written into a covering letter, or buried in pricing notes, can be treated as an unrequested departure.",
    checks: [
      "Does the RFT allow departures, and does it require them on a specific schedule?",
      "Are any qualifications sitting outside that schedule?",
      "Does the RFT say how departures will be assessed, or whether they may lead to the tender being set aside?",
      'If there are no departures, does the schedule still need to be lodged stating "nil"?',
    ],
  },
  {
    icon: Clock3,
    title: "6. Submission format and deadline traps",
    body: "Late lodgement, the wrong portal, the wrong file format or a missing signature can end a tender before anyone reads it.",
    checks: [
      "Closing date, time and timezone, confirmed against the calendar (and any addendum).",
      "Lodgement method: portal upload, email or hard copy, and any file size or naming rules.",
      "Whether separate files are required for price and non-price responses.",
      "Signature and authority requirements on the form of tender.",
      "Allow time for upload problems. Lodging in the last few minutes leaves no room to fix them.",
    ],
  },
];

const checklist = [
  ["1", "Every required returnable schedule listed, completed and attached", "Returnable schedules list, conditions of tendering"],
  ["2", "Mandatory briefing or site visit identified, attended and evidenced", "Conditions of tendering, key dates"],
  ["3", "All addenda downloaded, acknowledged and reflected in the submission", "Tender portal, addenda notices"],
  ["4", "Insurance types and minimum limits compared with current certificates", "Insurance or compliance clauses"],
  ["5", "Licences and registrations required for the work attached", "Compliance schedules, scope"],
  ["6", "Departures, if any, lodged only as the RFT allows", "Departures schedule, conditions of tendering"],
  ["7", "Closing date, time, timezone and lodgement method confirmed", "Cover page, lodgement instructions"],
  ["8", "Form of tender signed by an authorised person", "Form of tender"],
  ["9", "Declarations completed, such as conflict of interest or WA Buy Local where required", "Declaration schedules"],
  ["10", "Clarification questions submitted before the Q&A cutoff", "Key dates"],
];

const faqs = jsonLd["@graph"][4].mainEntity as Array<{
  name: string;
  acceptedAnswer: { text: string };
}>;

export default function WaRftComplianceChecklistPage() {
  return (
    <div className="site-shell">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <SiteHeader />
      <article className="wrap guide">
        <nav className="guide-crumb" aria-label="Breadcrumb">
          <Link href="/">BidCheck AU</Link>
          <span aria-hidden="true">›</span>
          <span>WA RFT compliance checklist</span>
        </nav>

        <header className="guide-hero card">
          <p className="eyebrow">WA council and government tenders</p>
          <h1>WA RFT compliance checklist for council and government tenders</h1>
          <p>
            A tender can be well priced and still be set aside because a required schedule is missing, a mandatory
            briefing was skipped, or an addendum wasn&apos;t picked up. Those are lodgement problems, not pricing
            problems, and they are usually avoidable if someone checks the RFT properly before the estimating starts.
          </p>
          <p>
            This checklist covers the compliance traps that catch WA subcontractors, what to look for in the RFT, and
            how to see them laid out in a free sample report. Use it as a council tender compliance checklist for WA
            local government RFTs, or for tenders lodged through Tenders WA.
          </p>
          <div className="guide-actions">
            <Link className="btn btn-primary" href="/sample">
              Open the free sample report
            </Link>
            <Link className="guide-text-link" href="/">
              Check your own RFT
            </Link>
          </div>
          <p className="guide-byline">
            BidCheck AU by Anaxa · Perth, Western Australia · Decision support, not legal advice
          </p>
        </header>

        <section className="guide-section">
          <h2>Six compliance traps that can knock a WA tender out before price is compared</h2>
          <p>
            Every RFT sets its own rules, so the conditions of tendering in the document in front of you always win
            over any general checklist. These are the areas worth checking first.
          </p>
          <div className="guide-traps">
            {traps.map((trap) => {
              const Icon = trap.icon;
              return (
                <section className="card guide-trap" key={trap.title}>
                  <div className="guide-trap-head">
                    <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
                    <h3>{trap.title}</h3>
                  </div>
                  <p>{trap.body}</p>
                  <p className="guide-check-label">Check:</p>
                  <ul>
                    {trap.checks.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        </section>

        <section className="guide-section">
          <h2>Printable-style checklist</h2>
          <div className="guide-table-wrap card">
            <table className="guide-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Item</th>
                  <th>Where to look in the RFT</th>
                  <th>Done</th>
                </tr>
              </thead>
              <tbody>
                {checklist.map(([num, item, where]) => (
                  <tr key={num}>
                    <td data-label="#">{num}</td>
                    <td data-label="Item">{item}</td>
                    <td data-label="Where to look in the RFT">{where}</td>
                    <td data-label="Done">☐</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="guide-section card">
          <h2>WALGA Preferred Supplier Program: dates to know for 2027</h2>
          <p>
            If you supply WA local governments, the WALGA Preferred Supplier Program (PSP) is worth having on the
            calendar.
          </p>
          <ul>
            <li>WALGA says suppliers need a Local Government endorsement before a PSP tender.</li>
            <li>PSP onboarding generally runs through RFTs, twice a year.</li>
            <li>
              For the next intended process, in March 2027, the Local Government endorsement deadline is close of
              business on 28 February 2027.
            </li>
          </ul>
          <p>
            Local governments can also run their own tenders outside the PSP, so a council RFT compliance check is
            useful either way.
          </p>
          <p>
            To be clear: BidCheck AU and Anaxa do not grant, arrange or influence WALGA preferred supplier status or
            any endorsement. Checking an RFT for compliance requirements is a separate step from the endorsement and
            PSP process itself. Confirm current requirements directly with WALGA.
          </p>
        </section>

        <section className="guide-section card">
          <h2>Worked example: a fictional City of Wattlebank council RFT</h2>
          <p>
            The free BidCheck AU sample is a <strong>fictional</strong> council tender, &quot;Road Rehabilitation and
            Street Lighting Upgrade — Harbourview Industrial Precinct&quot;, issued by the fictional City of
            Wattlebank (RFT 2026/14). It is for demonstration only. It shows how BidCheck AU lays out a tender before
            you start pricing.
          </p>
          <p>What the sample report shows:</p>
          <ul>
            <li>
              <strong>Go/No-Go score.</strong> CONDITIONAL at 45/100, with the note that there are no confirmed
              submission blockers but 7 mandatory checks still need verification before lodgement.
            </li>
            <li>
              <strong>Mandatory compliance matrix.</strong> Each requirement is classed (for example hard submission
              blocker, pre-award gap, or desirable) and given a status and a page reference. In the sample, public
              liability of $20 million passes on the self-reported profile, while workers compensation, professional
              indemnity of $5 million, licences and the WA Buy Local declaration are marked CHECK.
            </li>
            <li>
              <strong>Returnable schedules tracker.</strong> 11 returnable schedules, A to K, each with its page
              reference, from the Form of Tender through to Departures from the Conditions of Contract.
            </li>
            <li>
              <strong>Key dates.</strong> Tender closing at 2:00pm AWST on Thursday 18 March 2027, a mandatory site
              briefing at 10:00am AWST on Thursday 18 February 2027, and a clarification cutoff at 5:00pm AWST on
              Friday 5 March 2027.
            </li>
            <li>
              <strong>Commercial red flags.</strong> Liquidated damages of $2,500 per day capped at 10% of the
              contract sum, and an uncapped indemnity, are both marked HIGH, alongside retention, the AS 4000
              contract form, special conditions and a tight programme.
            </li>
          </ul>
          <p>
            Mapped back to the traps above: the sample flags a mandatory briefing (trap 2), insurance checks still
            open (trap 4), a departures schedule that must be dealt with (trap 5), and 11 returnables to complete
            (trap 1).
          </p>
          <div className="guide-actions">
            <Link className="btn btn-primary" href="/sample">
              Open the free City of Wattlebank sample
            </Link>
          </div>
          <p>No login needed. The sample is fictional and for demonstration only.</p>
        </section>

        <section className="guide-section card">
          <h2>What BidCheck AU does, and what it doesn&apos;t</h2>
          <p>
            BidCheck AU reads the RFT pack you upload, up to 12 PDFs and 50 MB combined, including returnable
            schedules and addenda, and returns a Go/No-Go brief: hard blockers, compliance gaps, returnables and
            commercial risks. Uploaded PDFs are processed in memory and not stored.
          </p>
          <p>
            It is a decision aid for estimators. It does not lodge tenders, guarantee compliance, or replace a full
            commercial and legal review of the RFT, addenda or conditions of contract. It is not legal advice. Always
            verify every extracted date, insurance threshold and returnable against the original PDF before lodging.
          </p>
        </section>

        <section className="guide-section">
          <h2>Pricing</h2>
          <div className="guide-table-wrap card">
            <table className="guide-table">
              <thead>
                <tr>
                  <th>Plan</th>
                  <th>Price</th>
                  <th>What&apos;s included</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td data-label="Plan">
                    <strong>Single Tender</strong>
                  </td>
                  <td data-label="Price">
                    <strong>A$79</strong>
                  </td>
                  <td data-label="What's included">
                    Full Go/No-Go brief for one uploaded RFT, compliance matrix, citations and exports.
                  </td>
                </tr>
                <tr>
                  <td data-label="Plan">
                    <strong>Unlimited Monthly</strong>
                  </td>
                  <td data-label="Price">
                    <strong>A$99/mo</strong>
                  </td>
                  <td data-label="What's included">
                    Unlimited uploaded RFT analyses, for teams pricing every week. Cancel anytime.
                  </td>
                </tr>
                <tr>
                  <td data-label="Plan">
                    <strong>Free sample</strong>
                  </td>
                  <td data-label="Price">
                    <strong>Free</strong>
                  </td>
                  <td data-label="What's included">
                    The fictional City of Wattlebank sample report, no login.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p>
            Prices in AUD. No GST charged. BidCheck AU is operated by Anaxa, which is not currently registered for
            GST.
          </p>
          <p>No GST charged — not currently registered for GST · ABN 32 699 029 591</p>
          <div className="guide-actions">
            <Link className="btn btn-primary" href="/">
              Check your RFT
            </Link>
            <Link className="guide-text-link" href="/#pricing">
              See pricing
            </Link>
          </div>
        </section>

        <section className="guide-section card">
          <h2>If the RFT asks for capability or experience material</h2>
          <p>
            Some RFTs ask for a capability statement or experience evidence as part of the submission. Anaxa writes
            fixed-price capability statements for WA civil, earthmoving, electrical, trade and engineering
            subcontractors, delivered in 5–7 business days from complete client inputs, at A$1,500 Founding Client Offer
            (first 3 clients) / A$1,750 standard · No GST charged.
          </p>
          <p>
            A capability statement supports a submission. It is not formal prequalification, Main Roads WA or WALGA
            panel membership, or a guarantee of tender invitations.
          </p>
          <p className="guide-inline-links">
            <a href="https://anaxabids.com.au/" target="_blank" rel="noopener noreferrer">
              Anaxa capability statements
            </a>
            <a href="https://anaxabids.com.au/live/redbank-civil" target="_blank" rel="noopener noreferrer">
              Fictional Redbank Civil before-and-after demo
            </a>
          </p>
        </section>

        <section className="guide-section" id="faq">
          <h2>Frequently asked questions</h2>
          <div className="guide-faqs">
            {faqs.map((faq) => (
              <section className="card" key={faq.name}>
                <h3>{faq.name}</h3>
                <p>
                  {faq.name === "Are uploaded tender PDFs stored?" ? (
                    <>
                      BidCheck AU processes uploaded tender PDFs in memory and does not store them. See the{" "}
                      <Link href="/privacy">BidCheck AU privacy policy</Link> for details.
                    </>
                  ) : (
                    faq.acceptedAnswer.text
                  )}
                </p>
              </section>
            ))}
          </div>
        </section>

        <section className="guide-section card guide-close">
          <h2>See the checklist applied to a real-looking council RFT</h2>
          <p>
            Open the free fictional City of Wattlebank sample to see the Go/No-Go score, compliance matrix,
            returnable schedules tracker and commercial red flags in one report. Then upload your own RFT when
            you&apos;re ready.
          </p>
          <div className="guide-actions">
            <Link className="btn btn-primary" href="/sample">
              Open the free sample
            </Link>
            <Link className="btn btn-secondary" href="/">
              Analyse your RFT
            </Link>
          </div>
        </section>
      </article>
      <SiteFooter />
    </div>
  );
}
