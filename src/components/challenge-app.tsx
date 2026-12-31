"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { DecisionBriefPanel } from "@/components/decision-brief";
import { CHALLENGE_DEFAULTS, CHALLENGE_PACKS, CHALLENGE_PRESETS, isChallengePackId, type ChallengePackId } from "@/lib/challenge-catalog";
import { exportFileName } from "@/lib/export-name";
import { markChallengeRan, markChallengeStarted } from "@/lib/funnel-session";
import {
  actionChecklistRows,
  buildHandoffPdf,
  commercialRiskRows,
  downloadBytes,
  downloadText,
  handoffCalendar,
  matrixXlsx,
  prioritisedMatrixRows,
  rowsToCsv,
} from "@/lib/handoff-exports";
import { trackEvent } from "@/lib/analytics";
import {
  FICTIONAL_SAMPLE_LABEL,
  type AnalysisReport,
  type Citation,
  type CompanyProfile,
  type InsuranceLevel,
  type PiLevel,
  type TradeType,
} from "@/lib/types";

const TRADES: TradeType[] = ["civil", "electrical", "earthmoving", "plumbing", "building", "engineering", "other"];
const PL: InsuranceLevel[] = ["none", "10m", "20m", "50m"];
const PI: PiLevel[] = ["none", "2m", "5m", "10m"];

export function ChallengeApp({ initialPack }: { initialPack?: string }) {
  const startPack = initialPack && isChallengePackId(initialPack) ? initialPack : "civil-infrastructure";
  const [packId, setPackId] = useState<ChallengePackId>(startPack);
  const [profile, setProfile] = useState<CompanyProfile>(CHALLENGE_DEFAULTS[startPack]);
  const [expiries, setExpiries] = useState({ plExpiry: "", piExpiry: "", wcExpiry: "", electricalLicenceExpiry: "" });
  const [report, setReport] = useState<AnalysisReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewer, setViewer] = useState<{ href: string; page: number; title: string; nonce: number } | null>(null);
  const viewerRef = useRef<HTMLDivElement>(null);
  const pack = CHALLENGE_PACKS.find((item) => item.id === packId) ?? CHALLENGE_PACKS[0];
  const autoRan = useRef(false);

  useEffect(() => {
    if (!viewer) return;
    viewerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [viewer]);

  useEffect(() => {
    if (autoRan.current) return;
    autoRan.current = true;
    void run(startPack, CHALLENGE_DEFAULTS[startPack]);
    // First landing, including a deep-linked pack, starts the challenge once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function choosePack(id: ChallengePackId) {
    setPackId(id);
    setProfile(CHALLENGE_DEFAULTS[id]);
    setReport(null);
    setViewer(null);
  }

  function updateProfile(next: CompanyProfile) {
    setProfile(next);
    trackEvent("challenge_profile_edit", { path: "/challenge" });
  }

  function openDocument(href: string, title: string, page = 1) {
    setViewer({ href, title, page, nonce: Date.now() });
    trackEvent("challenge_doc_open", { path: "/challenge" });
  }

  function jumpTo(citation: Citation | null) {
    if (!citation?.fileName) return;
    const document = pack.documents.find((item) => item.fileName === citation.fileName);
    if (!document) return;
    openDocument(document.href, document.title, citation.page ?? 1);
  }

  async function run(nextPack = packId, nextProfile = profile) {
    setBusy(true);
    setError(null);
    if (markChallengeStarted()) trackEvent("challenge_start", { path: "/challenge" });
    trackEvent("challenge_run", { path: "/challenge" });
    try {
      const response = await fetch("/api/challenge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ packId: nextPack, profile: { ...nextProfile, ...expiries } }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Challenge analysis failed.");
      setReport(data.report);
      markChallengeRan();
      trackEvent("challenge_complete", { path: "/challenge" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Challenge analysis failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="wrap challenge-page">
      <p className="eyebrow">Free Tender Risk Challenge</p>
      <h1>Read the pack. Change the profile. See what a second check catches.</h1>
      <p className="lead">
        These are fictional sample tenders, not real RFTs. No sign-up and no sales call. The challenge uses the
        BidCheck rules engine and a cached briefing. It does not call a paid AI model. It does not replace reading
        the documents.
      </p>
      <p className="fictional-banner">{FICTIONAL_SAMPLE_LABEL}</p>

      <section className="challenge-packs">
        {CHALLENGE_PACKS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={item.id === packId ? "challenge-pack active" : "challenge-pack"}
            aria-pressed={item.id === packId}
            onClick={() => choosePack(item.id)}
          >
            <strong>{item.sector}</strong>
            <span>{item.title}</span>
            <small>{item.summary}</small>
          </button>
        ))}
      </section>

      <section className="challenge-layout">
        <div>
          <h2>Original documents</h2>
          <ul className="challenge-docs">
            {pack.documents.map((document) => (
              <li key={document.fileName}>
                <button type="button" onClick={() => openDocument(document.href, document.title)}>
                  {document.title}
                </button>
                <a href={document.href} target="_blank" rel="noreferrer">
                  Open PDF
                </a>
              </li>
            ))}
          </ul>
          {viewer ? (
            <div className="challenge-viewer" ref={viewerRef}>
              <p>
                {viewer.title} · page {viewer.page}
              </p>
              <iframe
                key={`${viewer.href}-${viewer.page}-${viewer.nonce}`}
                title={`${viewer.title} page ${viewer.page}`}
                src={`${viewer.href}#page=${viewer.page}&zoom=page-width`}
              />
            </div>
          ) : (
            <p className="muted">Open a document to read it here with page numbers.</p>
          )}
        </div>

        <div>
          <h2>Sample business profile</h2>
          <div className="preset-row">
            {CHALLENGE_PRESETS.map((preset) => (
              <button key={preset.id} type="button" onClick={() => updateProfile(preset.profile)}>
                {preset.label}
              </button>
            ))}
          </div>
          <div className="challenge-profile">
            <label>
              Trade
              <select
                value={profile.tradeType}
                onChange={(event) => updateProfile({ ...profile, tradeType: event.target.value as TradeType })}
              >
                {TRADES.map((trade) => (
                  <option key={trade} value={trade}>
                    {trade}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Public liability
              <select
                value={profile.publicLiability}
                onChange={(event) => updateProfile({ ...profile, publicLiability: event.target.value as InsuranceLevel })}
              >
                {PL.map((level) => (
                  <option key={level} value={level}>
                    {level}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Professional indemnity
              <select
                value={profile.professionalIndemnity}
                onChange={(event) =>
                  updateProfile({ ...profile, professionalIndemnity: event.target.value as PiLevel })
                }
              >
                {PI.map((level) => (
                  <option key={level} value={level}>
                    {level}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Prequalifications
              <input
                value={profile.prequalifications ?? ""}
                onChange={(event) => updateProfile({ ...profile, prequalifications: event.target.value })}
              />
            </label>
            <label className="check-line">
              <input
                type="checkbox"
                checked={profile.workersComp}
                onChange={(event) => updateProfile({ ...profile, workersComp: event.target.checked })}
              />
              Workers compensation held
            </label>
            <label className="check-line">
              <input
                type="checkbox"
                checked={profile.iso9001}
                onChange={(event) => updateProfile({ ...profile, iso9001: event.target.checked })}
              />
              ISO 9001
            </label>
            <label className="check-line">
              <input
                type="checkbox"
                checked={profile.iso45001}
                onChange={(event) => updateProfile({ ...profile, iso45001: event.target.checked })}
              />
              ISO 45001
            </label>
            <label className="check-line">
              <input
                type="checkbox"
                checked={profile.electricalLicence}
                onChange={(event) => updateProfile({ ...profile, electricalLicence: event.target.checked })}
              />
              Electrical contractor licence
            </label>
            <label className="check-line">
              <input
                type="checkbox"
                checked={Boolean(profile.highRiskWorkLicences)}
                onChange={(event) => updateProfile({ ...profile, highRiskWorkLicences: event.target.checked })}
              />
              High-risk work licences
            </label>
            <label>
              Mandatory site visit attended
              <select
                value={profile.siteVisitStatus ?? (profile.siteVisitAttended ? "yes" : "unknown")}
                onChange={(event) => {
                  const siteVisitStatus = event.target.value as "yes" | "no" | "unknown";
                  updateProfile({ ...profile, siteVisitStatus, siteVisitAttended: siteVisitStatus === "yes" });
                }}
              >
                <option value="unknown">Unknown</option>
                <option value="yes">Yes</option>
                <option value="no">No</option>
              </select>
            </label>
            <label>
              Public liability expiry
              <input
                type="date"
                value={expiries.plExpiry}
                onChange={(event) => {
                  setExpiries({ ...expiries, plExpiry: event.target.value });
                  trackEvent("challenge_profile_edit", { path: "/challenge" });
                }}
              />
            </label>
            <label>
              Professional indemnity expiry
              <input
                type="date"
                value={expiries.piExpiry}
                onChange={(event) => {
                  setExpiries({ ...expiries, piExpiry: event.target.value });
                  trackEvent("challenge_profile_edit", { path: "/challenge" });
                }}
              />
            </label>
            <label className="check-line">
              <input
                type="checkbox"
                checked={profile.waBased}
                onChange={(event) => updateProfile({ ...profile, waBased: event.target.checked })}
              />
              WA-based
            </label>
          </div>
          <button type="button" className="btn" onClick={() => void run()} disabled={busy}>
            {busy ? "Checking the pack…" : "Run the challenge"}
          </button>
          {error ? <p className="error">{error}</p> : null}
        </div>
      </section>

      {report ? (
        <section className="challenge-result">
          <p className="fictional-banner">{FICTIONAL_SAMPLE_LABEL}</p>
          <h2>
            {report.verdict} · {report.score}/100
          </h2>
          <p>
            {report.principal} — {report.tenderTitle}
          </p>
          <p className="muted">
            Decision support only. Verify every finding against the original PDF before you price or lodge.
          </p>
          {report.briefing ? <p>{report.briefing.summary}</p> : null}
          <DecisionBriefPanel report={report} onJump={jumpTo} />
          <div className="action-group">
            <button type="button" className="btn btn-secondary" onClick={() => { downloadText(rowsToCsv(prioritisedMatrixRows(report)), exportFileName(report, "matrix.csv"), "text/csv"); trackEvent("challenge_export", { path: "/challenge" }); }}>
              Compliance matrix CSV
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => { downloadBytes(matrixXlsx(report), exportFileName(report, "matrix.xlsx"), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"); trackEvent("challenge_export", { path: "/challenge" }); }}>
              Compliance matrix XLSX
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => { downloadText(rowsToCsv(actionChecklistRows(report)), exportFileName(report, "actions.csv"), "text/csv"); trackEvent("challenge_export", { path: "/challenge" }); }}>
              Action checklist
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => { downloadText(rowsToCsv(commercialRiskRows(report)), exportFileName(report, "risks.csv"), "text/csv"); trackEvent("challenge_export", { path: "/challenge" }); }}>
              Commercial risks
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => { downloadText(handoffCalendar(report), exportFileName(report, "dates.ics"), "text/calendar"); trackEvent("challenge_export", { path: "/challenge" }); }}>
              Key dates (.ics)
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => { void buildHandoffPdf(report).then((bytes) => downloadBytes(bytes, exportFileName(report, "handoff.pdf"), "application/pdf")); trackEvent("challenge_export", { path: "/challenge" }); }}>
              Handoff PDF
            </button>
          </div>
          <p>
            <Link
              href="/#pricing"
              onClick={() => trackEvent("challenge_to_checkout", { path: "/challenge" })}
            >
              Check a real tender — A$79 single or A$99/mo
            </Link>
          </p>
        </section>
      ) : null}
    </main>
  );
}

