"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  HardHat,
  Sparkles,
} from "lucide-react";
import { ActionRegisterPanel } from "@/components/action-register";
import { DecisionBriefPanel } from "@/components/decision-brief";
import { downloadCsv } from "@/lib/csv";
import {
  actionChecklistRows,
  actionRegisterRows,
  buildHandoffPdf,
  commercialRiskRows,
  downloadBytes,
  downloadText,
  matrixXlsx,
  prioritisedMatrixRows,
  registerEmailText,
  registerXlsx,
  rowsToCsv,
} from "@/lib/handoff-exports";
import { buildActionRegister } from "@/lib/handoff-register";
import { downloadExecutivePdf } from "@/lib/executive-pdf";
import { downloadTenderIcs } from "@/lib/ics";
import {
  loadCurrentReport,
  loadRecentReports,
  normalizeReport,
  persistReport,
  type RecentReport,
} from "@/lib/profile-storage";
import { loadVerificationRecord, saveVerificationRecord } from "@/lib/verification-record";
import { expiryLabel, expiryStatus } from "@/lib/expiry";
import { trackEvent } from "@/lib/analytics";
import { exportFileName } from "@/lib/export-name";
import { challengeRanThisSession } from "@/lib/funnel-session";
import type { SavedCompanyProfile } from "@/lib/account-profile";
import {
  applyAccountProfile,
  cacheAccountProfile,
  profileSourceLabel,
  profileSummaryLine,
  readBrowserProfileState,
  resolveBrowserProfile,
  type ProfileSource,
} from "@/lib/profile-state";
import {
  bidDecisionBrief,
  bidMeetingSummary,
  isBaselineCoverGap,
  briefingStatus,
  closingFacts,
  complianceTally,
  shownCompliance,
  unconfirmedItems,
  contractForm,
  formatCitation,
  highRedFlagCount,
  needsCapabilityStatement,
  dateCardLabel,
  supersededDateWording,
} from "@/lib/report-facts";
import {
  emptyTrackState,
  loadScheduleTracker,
  saveScheduleTracker,
  trackedSchedules,
  type ScheduleTracker,
} from "@/lib/schedule-tracker";
import {
  DEFAULT_PROFILE,
  FICTIONAL_SAMPLE_LABEL,
  FINDING_CLASS_LABEL,
  INCOMPLETE_PACK_LABEL,
  type AnalysisReport,
  type CompanyProfile,
  type ComplianceStatus,
  type FindingClass,
  type Verdict,
  type VerificationRecord,
} from "@/lib/types";

const JUMPS = [
  { id: "register", label: "Register" },
  { id: "summary", label: "Summary" },
  { id: "dates", label: "Dates" },
  { id: "compliance", label: "Compliance" },
  { id: "schedules", label: "Schedules" },
  { id: "flags", label: "Red Flags" },
];

export function ReportApp({
  initialReport,
  sampleLanding = false,
}: {
  initialReport?: AnalysisReport;
  sampleLanding?: boolean;
}) {
  const seeded = initialReport ? normalizeReport(initialReport) : null;
  const [report, setReport] = useState<AnalysisReport | null>(seeded);
  const [tracker, setTracker] = useState<ScheduleTracker>({ states: {}, custom: [] });
  const [customName, setCustomName] = useState("");
  const [filter, setFilter] = useState<"all" | "attention">("all");
  const [copied, setCopied] = useState<string | null>(null);
  const [recent, setRecent] = useState<RecentReport[]>([]);
  const [exporting, setExporting] = useState(false);
  const [activeTab, setActiveTab] = useState("summary");
  const [verification, setVerification] = useState<VerificationRecord>({ reviewer: "", verifiedOn: "", notes: "" });
  const [savedTenderId, setSavedTenderId] = useState<string | null>(null);
  const [companyProfile, setCompanyProfile] = useState<SavedCompanyProfile | null>(null);
  const [saveNote, setSaveNote] = useState<string | null>(null);
  const [sampleSettled, setSampleSettled] = useState(!sampleLanding);
  const [activeProfileSource, setActiveProfileSource] = useState<ProfileSource>("default");
  const [activeProfileSummary, setActiveProfileSummary] = useState<CompanyProfile | null>(null);

  useEffect(() => {
    const parsed = initialReport ? normalizeReport(initialReport) : loadCurrentReport();
    setRecent(loadRecentReports());
    if (!parsed) return;
    setReport(parsed);
    persistReport(parsed);
    setTracker(loadScheduleTracker(parsed.id));
    setVerification(loadVerificationRecord(parsed.id));

    const tenderId = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("tenderId") : null;
    if (tenderId) {
      setSavedTenderId(tenderId);
      void fetch(`/api/tenders/${tenderId}`)
        .then(async (response) => {
          const data = await response.json();
          if (!response.ok || !data.report) return;
          const next = normalizeReport(data.report as AnalysisReport);
          setReport(next);
          persistReport(next);
          if (data.checklist) {
            setTracker(data.checklist);
            saveScheduleTracker(next.id, data.checklist);
          }
          if (data.verification) {
            setVerification(data.verification);
            saveVerificationRecord(next.id, data.verification);
          }
        })
        .catch(() => undefined);
    }
    if (!sampleLanding) {
      void fetch("/api/auth/me")
        .then((response) => response.json())
        .then((data: { profile?: SavedCompanyProfile }) => {
          if (data.profile) setCompanyProfile(data.profile);
        })
        .catch(() => undefined);
      return;
    }

    void settleSampleProfile();
  }, [initialReport, sampleLanding]);

  async function settleSampleProfile() {
    let signedIn = false;
    let accountProfile: CompanyProfile | null = null;
    try {
      const response = await fetch("/api/auth/me");
      const data = (await response.json()) as {
        signedIn?: boolean;
        profile?: SavedCompanyProfile;
        analysisProfile?: CompanyProfile;
      };
      signedIn = Boolean(data.signedIn);
      if (data.profile) setCompanyProfile(data.profile);
      if (data.signedIn && data.analysisProfile) {
        accountProfile = data.analysisProfile;
        cacheAccountProfile(data.analysisProfile);
      }
    } catch {
      // Signed-out sample visits keep the locally saved profile.
    }
    const resolved = resolveBrowserProfile(signedIn, accountProfile);
    const profile = resolved.profile;
    setActiveProfileSource(resolved.source);
    setActiveProfileSummary(profile);

    if (JSON.stringify(profile) !== JSON.stringify(DEFAULT_PROFILE)) {
      try {
        const response = await fetch("/api/analyse", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sample: true, profile }),
        });
        const data = await response.json();
        if (response.ok && data.report) {
          const next = normalizeReport(data.report as AnalysisReport);
          setReport(next);
          persistReport(next);
          setTracker(loadScheduleTracker(next.id));
          setVerification(loadVerificationRecord(next.id));
          setRecent(loadRecentReports());
        }
      } catch {
        // Keep the server-rendered sample if recomputation fails, but only after the check settles.
      }
    }

    setSampleSettled(true);
    document.documentElement.setAttribute("data-sample-ready", "1");
    document.documentElement.removeAttribute("data-sample-pending");
  }

  const schedules = useMemo(() => (report ? trackedSchedules(report, tracker) : []), [report, tracker]);

  const progress = useMemo(() => {
    if (!schedules.length) return 0;
    const done = schedules.filter((item) => item.done).length;
    return Math.round((done / schedules.length) * 100);
  }, [schedules]);

  const visibleCompliance = useMemo(() => {
    if (!report) return [];
    const shown = shownCompliance(report);
    if (filter === "all") return shown;
    return shown.filter((item) => item.status === "missing" || item.status === "check");
  }, [filter, report]);

  function persistTracker(next: ScheduleTracker) {
    if (!report) return;
    setTracker(next);
    saveScheduleTracker(report.id, next);
    if (savedTenderId) {
      void fetch(`/api/tenders/${savedTenderId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ checklist: next }),
      }).catch(() => undefined);
    }
  }

  function syncVerification(next: VerificationRecord) {
    if (!savedTenderId) return;
    void fetch(`/api/tenders/${savedTenderId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ verification: next }),
    }).catch(() => undefined);
  }

  async function saveTender() {
    if (!report || report.preview || report.fictionalSample) return;
    const response = await fetch("/api/tenders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tenderId: savedTenderId,
        report,
        checklist: tracker,
        verification,
        sourceFiles: report.fileNames,
      }),
    });
    const data = await response.json();
    if (response.status === 401) {
      window.location.href = "/account";
      return;
    }
    if (!response.ok) {
      setSaveNote(data.error || "Could not save this tender.");
      return;
    }
    setSavedTenderId(data.tenderId);
    setSaveNote(data.diff ? `Saved v${data.version}. ${data.diff}` : `Saved to My Tenders as v${data.version}.`);
  }

  function updateSchedule(id: string, patch: Partial<{ done: boolean; owner: string; dueDate: string }>) {
    const current = tracker.states[id] ?? emptyTrackState();
    persistTracker({
      ...tracker,
      states: { ...tracker.states, [id]: { ...current, ...patch } },
    });
  }

  function addCustomReturnable() {
    const name = customName.trim();
    if (!report || name.length < 3) return;
    const id = `custom-${Date.now()}`;
    persistTracker({
      states: { ...tracker.states, [id]: emptyTrackState() },
      custom: [...tracker.custom, { id, name, required: true, citation: null }],
    });
    setCustomName("");
  }

  function exportCalendar() {
    if (!report || report.preview || !sampleSettled) return;
    downloadTenderIcs(report, schedules);
  }

  async function copySummary() {
    if (!report || !sampleSettled) return;
    await navigator.clipboard.writeText(bidMeetingSummary(report));
    setCopied("Bid meeting summary copied.");
  }

  async function copyRegister() {
    if (!report || report.preview || !sampleSettled) return;
    await navigator.clipboard.writeText(registerEmailText(report));
    setCopied("Action register copied. Paste it into Outlook or Teams.");
  }

  async function exportPdf() {
    if (!report || report.preview || !sampleSettled) return;
    setExporting(true);
    try {
      await downloadExecutivePdf(report, schedules, verification);
    } finally {
      setExporting(false);
    }
  }

  async function checkout(plan: "single" | "monthly") {
    trackEvent("checkout_click", { path: "/report", plan });
    if (challengeRanThisSession()) trackEvent("challenge_to_checkout", { path: "/report", plan });
    const response = await fetch("/api/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ plan }),
    });
    const data = await response.json();
    if (data.url) {
      window.location.href = data.url;
      return;
    }
    setCopied(data.message || data.error || "Checkout could not start.");
  }

  if (!report) {
    return (
      <div className="wrap report">
        <div className="card">
          <h2>No analysis loaded</h2>
          <p className="muted">Upload an RFT or run the sample tender to open a scorecard.</p>
          <Link className="btn btn-primary" href="/">
            Back to BidCheck AU
          </Link>
        </div>
        {recent.length ? <RecentSwitcher recent={recent} /> : null}
      </div>
    );
  }

  const close = closingFacts(report);
  const tally = complianceTally(report);
  const locked = report.preview;
  const briefing = briefingStatus(report);
  const contract = contractForm(report);
  const highFlags = highRedFlagCount(report);

  return (
    <div className="wrap report">
      <div className="report-bar no-print">
        <Link className="back-link" href="/">
          <ArrowLeft size={16} strokeWidth={1.75} />
          Analyse another RFT
        </Link>
        {locked ? null : (
          <div className="action-group">
            <button
              className="btn btn-primary"
              type="button"
              disabled={!sampleSettled}
              onClick={() => sampleSettled && downloadBytes(registerXlsx(report), exportFileName(report, "action-register.xlsx"), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}
            >
              <Download size={16} strokeWidth={1.75} />
              Action register XLSX
            </button>
            <button className="btn btn-secondary" type="button" onClick={() => void exportPdf()} disabled={exporting || !sampleSettled}>
              <Download size={16} strokeWidth={1.75} />
              {exporting ? "Preparing PDF…" : "Download Executive Brief (.pdf)"}
            </button>
            <button className="btn btn-secondary" type="button" onClick={() => sampleSettled && downloadCsv(report, schedules)} disabled={!sampleSettled}>
              <FileText size={16} strokeWidth={1.75} />
              Export CSV
            </button>
            <button
              className="btn btn-secondary"
              type="button"
              disabled={!sampleSettled}
              onClick={() => sampleSettled && downloadText(rowsToCsv(prioritisedMatrixRows(report)), exportFileName(report, "matrix.csv"), "text/csv")}
            >
              Compliance matrix CSV
            </button>
            <button
              className="btn btn-secondary"
              type="button"
              disabled={!sampleSettled}
              onClick={() => sampleSettled && downloadBytes(matrixXlsx(report), exportFileName(report, "matrix.xlsx"), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}
            >
              Compliance matrix XLSX
            </button>
            <button
              className="btn btn-secondary"
              type="button"
              disabled={!sampleSettled}
              onClick={() => sampleSettled && downloadText(rowsToCsv(actionChecklistRows(report)), exportFileName(report, "actions.csv"), "text/csv")}
            >
              Action checklist
            </button>
            <button
              className="btn btn-secondary"
              type="button"
              disabled={!sampleSettled}
              onClick={() => sampleSettled && downloadText(rowsToCsv(commercialRiskRows(report)), exportFileName(report, "risks.csv"), "text/csv")}
            >
              Commercial risks
            </button>
            <button
              className="btn btn-secondary"
              type="button"
              disabled={!sampleSettled}
              onClick={() => {
                if (!sampleSettled) return;
                void buildHandoffPdf(report).then((bytes) => downloadBytes(bytes, exportFileName(report, "handoff.pdf"), "application/pdf"));
              }}
            >
              Register PDF
            </button>
            <button
              className="btn btn-secondary"
              type="button"
              disabled={!sampleSettled}
              onClick={() => sampleSettled && downloadText(rowsToCsv(actionRegisterRows(report)), exportFileName(report, "action-register.csv"), "text/csv")}
            >
              Action register CSV
            </button>
            <button
              className="btn btn-line"
              type="button"
              onClick={exportCalendar}
              disabled={!sampleSettled}
              title="Downloaded .ics files don't auto-sync with later addenda — re-check the buyer portal and replace superseded events."
            >
              <CalendarPlus size={16} strokeWidth={1.75} />
              Export Calendar (.ics)
            </button>
            <button className="btn btn-secondary" type="button" onClick={() => void copyRegister()} disabled={!sampleSettled}>
              <Copy size={16} strokeWidth={1.75} />
              Copy as email
            </button>
            <button className="btn btn-secondary" type="button" onClick={() => void copySummary()} disabled={!sampleSettled}>
              <Copy size={16} strokeWidth={1.75} />
              Copy Summary
            </button>
            {report.fictionalSample ? null : (
              <button className="btn btn-line" type="button" onClick={() => void saveTender()}>
                Save to My Tenders
              </button>
            )}
          </div>
        )}
      </div>
      {copied ? <div className="ok">{copied}</div> : null}
      {saveNote ? <div className="ok">{saveNote}</div> : null}

      {report.fictionalSample || report.source === "sample" ? (
        <div className="sample-banner" role="status">
          {FICTIONAL_SAMPLE_LABEL}
        </div>
      ) : null}

      <section className="report-hero" id="summary">
        {report.preview ? null : <ScoreArc score={report.score} verdict={report.verdict} />}
        <div>
          {report.preview ? null : (
          <span className={`badge ${report.verdict}`}>
            {report.verdict}
          </span>
          )}
          {sampleLanding ? (
            <>
              <h1 style={{ margin: "8px 0" }}>Free sample WA council RFT report</h1>
              <h2 className="report-tender-title">{report.tenderTitle}</h2>
              <p className="profile-source-pill">
                {profileSourceLabel(activeProfileSource)}
                {activeProfileSummary ? ` · ${profileSummaryLine(activeProfileSummary)}` : ""}
              </p>
              {activeProfileSource === "session" ? (
                <p className="profile-override-actions">
                  <button
                    type="button"
                    onClick={() => {
                      const account = readBrowserProfileState().accountProfile;
                      if (!account) return;
                      applyAccountProfile(account);
                      window.location.reload();
                    }}
                  >
                    Reset to saved account profile
                  </button>
                </p>
              ) : null}
            </>
          ) : null}
          {sampleLanding ? null : (
            <h1 style={{ margin: "8px 0" }}>{report.tenderTitle}</h1>
          )}
          <p className="meta-row">
            <span>{report.principal}</span>
            {report.reference ? <span>{report.reference}</span> : null}
            <span className="file-name">{report.fileName}</span>
            <span className="nums">
              {report.pageCount} {report.pageCount === 1 ? "page" : "pages"}
            </span>
            <span>{report.analysisLabel ?? (report.analysisMode === "ai" ? "AI extraction, quotes verified" : "AU/WA procurement parser")}</span>
          </p>
          <p>{report.summary}</p>
          {report.paidAnalysisNote ? <p className="muted">{report.paidAnalysisNote}</p> : null}
        </div>
      </section>

      {locked ? null : (
        <ActionRegisterPanel report={report} onCopy={() => void copyRegister()} />
      )}

      {locked ? null : <DecisionBriefPanel report={report} />}

      {(report.unreadPages ?? []).length ? (
        <section className="card" role="alert">
          <h2>Unread pages need a manual review</h2>
          <ul className="icon-list">
            {(report.unreadPages ?? []).map((item) => (
              <li key={item}><span>{item}</span></li>
            ))}
          </ul>
        </section>
      ) : null}

      {!report.preview && report.hardBlockerOverride && report.hardBlockers?.length ? (
        <section className="card hard-blocker-banner" role="alert">
          <h2>NO-GO: a mandatory submission requirement cannot be met</h2>
          <p>
            {report.compliance.some((item) => isBaselineCoverGap(item)) &&
            report.compliance.filter((item) => item.findingClass === "hard_blocker" && item.status === "missing").every((item) => isBaselineCoverGap(item))
              ? "Commercial/statutory NO-GO override is active. Establish baseline Public Liability and WA statutory Workers' Compensation cover before proceeding — this RFT checks certificates before award, not at lodgement."
              : "A mandatory submission requirement cannot be met. Resolve each blocker below before treating this tender as ready to lodge."}
          </p>
          <ul className="reason-list">
            {report.hardBlockers.map((blocker) => (
              <li key={blocker}>
                <AlertTriangle size={16} strokeWidth={1.75} />
                <span>{blocker}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {(report.onRequestDocuments ?? []).length ? (
        <section className="card">
          <h2>Documents available on request</h2>
          <p>These documents are available on request and are not required for submission.</p>
          <ul className="icon-list">
            {(report.onRequestDocuments ?? []).map((reference) => (
              <li key={reference}><span>{reference}</span></li>
            ))}
          </ul>
        </section>
      ) : null}

      {unconfirmedItems(report).length ? (
        <section className="card">
          <h2>Unconfirmed information</h2>
          <ul className="icon-list">
            {unconfirmedItems(report).map((item) => (
              <li key={item.id}><span>{item.requirement}: {item.detail}</span></li>
            ))}
          </ul>
        </section>
      ) : null}

      {report.incompletePack || report.missingDocuments ? (
        <section className="card missing-docs-card" role="alert">
          <h2>{INCOMPLETE_PACK_LABEL}</h2>
          <p>{report.missingDocuments?.detail ?? "Referenced pack documents are missing. Verify them before lodgement."} This is not a pass.</p>
          <ul className="icon-list">
            {(report.missingDocuments?.references ?? []).map((reference) => (
              <li key={reference}>
                <AlertTriangle size={16} strokeWidth={1.75} />
                <span>{reference}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="kpi-grid">
        <article className="fact">
          <div className="fact-label">
            <CalendarDays size={16} strokeWidth={1.75} />
            {close.timezone || report.timezoneLabel || "Closing"}
          </div>
          <strong>{report.preview ? "Available in the full report" : close.value}</strong>
          {report.preview ? (
            <em>Closing date available in the full report</em>
          ) : close.closed ? (
            <em className="closed-badge">CLOSED</em>
          ) : close.daysLeft !== null ? (
            <em className="nums">{close.daysLeft} days left</em>
          ) : null}
        </article>
        <article className="fact">
          <div className="fact-label">
            <HardHat size={16} strokeWidth={1.75} />
            Site Briefing & Contract
          </div>
          <strong>
            {briefing} · {contract}
          </strong>
        </article>
        <article className="fact">
          <div className="fact-label">
            <AlertTriangle size={16} strokeWidth={1.75} />
            High Red Flags
          </div>
          <strong className="nums">{locked ? "—" : highFlags}</strong>
          {locked ? <em>Preliminary — withheld until paid analysis</em> : highFlags > 0 ? <em className="flag-pill">HIGH</em> : <em style={{ color: "var(--go)" }}>None high</em>}
        </article>
        <article className="fact">
          <div className="fact-label">
            <CheckCircle2 size={16} strokeWidth={1.75} />
            Compliance Tally
          </div>
          {locked ? (
            <strong>Checks and pre-award gaps are available in the full report.</strong>
          ) : (
            <div className="tally">
              <span><i className="dot pass" />{tally.pass} Pass</span>
              <span><i className="dot check" />{tally.check} Check</span>
              {tally.missing > 0 ? <span><i className="dot missing" />{tally.missing} Missing compliance items</span> : null}
              <span>Missing documents: {tally.missingDocuments}</span>
              {tally.optional > 0 ? <span>Optional: {tally.optional}</span> : null}
              {tally.selfReported > 0 ? <span>Self-reported: {tally.selfReported}</span> : null}
              {tally.profileMeetsEvidenceOutstanding > 0 ? <span>Profile meets requirement; evidence still to attach: {tally.profileMeetsEvidenceOutstanding}</span> : null}
            </div>
          )}
        </article>
      </section>

      <BidDecisionBrief report={report} />

      <nav className="jump-tabs no-print" aria-label="Report sections">
        {JUMPS.map((item) => (
          <a
            key={item.id}
            href={`#${item.id}`}
            className={activeTab === item.id ? "active" : ""}
            onClick={(event) => {
              setActiveTab(item.id);
              event.currentTarget.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
            }}
          >
            {item.label}
          </a>
        ))}
      </nav>

      {locked ? (
        <section className="card unlock-card">
          <h2>Unlock the full tender brief</h2>
          <p>
            This unpaid preview is a preliminary parser signal. It does not show a definitive verdict, closed status, or exact red-flag and returnable counts. Confirm citations in the full report. Unlock the
            compliance matrix, page citations, returnable schedules, AI briefing notes and exports.
          </p>
          <div className="action-group" style={{ justifyContent: "flex-start", marginTop: 12 }}>
            <button className="btn btn-primary" type="button" onClick={() => void checkout("single")}>
              Unlock with A$79 Single Tender
            </button>
            <button className="btn btn-secondary" type="button" onClick={() => void checkout("monthly")}>
              A$99/mo Unlimited
            </button>
          </div>
        </section>
      ) : null}

      <div className="report-grid">
        <section className="card">
          <h2>Key reasons</h2>
          <ul className="reason-list">
            {report.reasons.map((reason) => (
              <li key={reason}>
                <CheckCircle2 size={16} strokeWidth={1.75} />
                <span>{reason}</span>
              </li>
            ))}
          </ul>
          {report.blockers.length ? (
            <>
              <h3 style={{ marginTop: 16 }}>Top blockers</h3>
              <ul className="reason-list">
                {report.blockers.map((blocker) => (
                  <li key={blocker}>
                    <AlertTriangle size={16} strokeWidth={1.75} />
                    <span>{blocker}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </section>

        <section className="card" id="dates">
          <h2>Critical dates and briefings</h2>
          <p className="cite">{report.timezoneLabel || report.timezoneNote}</p>
          <p className="cite">{report.timezoneNote}</p>
          {report.dates.map((item) => (
            <div key={item.id} style={{ marginBottom: 12 }}>
              <strong>
                {item.label}
                {item.mandatory ? " · mandatory" : ""}
              </strong>
              <div className="nums">{report.preview ? "Available in the full report" : dateCardLabel(item)}</div>
              <div className="cite">
                {item.time && item.timezone && !new RegExp(`\\b${item.timezone.match(/\\b(AWST|ACST|ACDT|AEST|AEDT)\\b/i)?.[1] ?? "never"}\\b`, "i").test(dateCardLabel(item)) ? `${item.timezone.match(/\\b(AWST|ACST|ACDT|AEST|AEDT)\\b/i)?.[1] ?? item.timezone} · ` : ""}
                {item.calendarNote ? `${item.calendarNote} · ` : ""}
                {locked ? "Page citation locked" : citeLabel(item.citation, report)}
              </div>
              {item.supersededValue ? (
                <div className="cite">
                  {supersededDateWording(item)}
                  {item.supersededCitation ? ` · ${citeLabel(item.supersededCitation, report)}` : ""}
                </div>
              ) : null}
              {item.verificationWarning ? <div className="cite">{item.verificationWarning}</div> : null}
            </div>
          ))}
        </section>
      </div>

      {!locked && report.briefing ? (
        <section className="card briefing-card">
          <h2>
            <Sparkles size={18} strokeWidth={1.75} />
            Estimator Briefing Notes
          </h2>
          <p>{report.briefing.summary}</p>
          {report.briefing.clarificationQuestions.length ? (
            <>
              <h3>{report.tenderPortal ? `${report.tenderPortal} clarification questions` : "Clarification questions for the buyer's tender portal"}</h3>
              <ol>
                {report.briefing.clarificationQuestions.map((question) => (
                  <li key={question}>{question}</li>
                ))}
              </ol>
            </>
          ) : null}
          {report.briefing.takeaways.length ? (
            <>
              <h3>Bid-strategy takeaways</h3>
              <ul className="icon-list">
                {report.briefing.takeaways.map((item) => (
                  <li key={item}>
                    <CheckCircle2 size={16} strokeWidth={1.75} />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </section>
      ) : null}

      <section className="card" id="compliance" style={{ marginTop: 16 }}>
        <div className="section-head">
          <h2>Mandatory compliance checklist</h2>
          {locked ? null : (
            <div className="segmented compact" role="group" aria-label="Compliance filter">
              <button type="button" className={filter === "all" ? "on" : ""} onClick={() => setFilter("all")}>
                All
              </button>
              <button
                type="button"
                className={filter === "attention" ? "on" : ""}
                onClick={() => setFilter("attention")}
              >
                Missing & Check
              </button>
            </div>
          )}
        </div>
        {locked ? (
          <p className="muted">The full compliance matrix and page citations unlock with a paid analysis.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="matrix">
              <thead>
                <tr>
                  <th>Requirement</th>
                  <th>Class</th>
                  <th>Status</th>
                  <th>Detail</th>
                  <th>Reference</th>
                </tr>
              </thead>
              <tbody>
                {visibleCompliance.map((item) => (
                  <tr key={item.id}>
                    <td data-label="Requirement">
                      <strong>{item.title ?? item.requirement}</strong>
                      {item.title && item.title !== item.requirement ? <div>{item.requirement}</div> : null}
                      <div className="cite">{item.category}</div>
                    </td>
                    <td data-label="Class">
                      <span className={`finding-badge ${item.findingClass}`}>
                        {isBaselineCoverGap(item) ? "Commercial / statutory NO-GO" : findingLabel(item.findingClass)}
                      </span>
                    </td>
                    <td data-label="Status">
                      <span className={`status-${item.status}`}>{buildActionRegister(report).find((row) => row.id === item.id)?.status ?? (item.attendanceReported ? "Reported complete pending confirmation" : statusLabel(item.status, item.selfReported))}</span>
                    </td>
                    <td data-label="Detail">
                      {item.detail}
                      {expiryBadge(item.id, companyProfile)}
                    </td>
                    <td data-label="Reference" className="cite">
                      {(() => {
                        const row = buildActionRegister(report).find((entry) => entry.id === item.id);
                        return row ? `${row.document} p.${row.page || "?"} ${row.clause}`.trim() : citeLabel(item.citation, report);
                      })()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="report-grid" style={{ marginTop: 16 }}>
        <section className="card" id="schedules">
          <div className="section-head">
            <h2>Returnable schedules tracker</h2>
            {locked ? null : (
              <button className="btn btn-line" type="button" onClick={exportCalendar}>
                <CalendarPlus size={16} strokeWidth={1.75} />
                Export Calendar (.ics)
              </button>
            )}
          </div>
          {locked ? null : (
            <p className="cite calendar-sync-note">
              Downloaded `.ics` files don&apos;t auto-sync with later addenda — re-check the buyer portal and replace superseded events.
              {(report.calendarOmittedReturnables ?? []).length ? ` Optional returnables omitted from the calendar: ${(report.calendarOmittedReturnables ?? []).join(", ")}.` : ""}
            </p>
          )}
          {locked ? (
            <p className="muted">Returnable schedules unlock with a paid analysis.</p>
          ) : (
            <>
              <p className="muted nums">{progress}% complete · saved on this device</p>
              <div className="progress">
                <span style={{ width: `${progress}%` }} />
              </div>
              {schedules.length === 0 ? (
                <p className="muted">No returnable schedules were clearly listed. Check the lodgement clause in the PDF.</p>
              ) : (
                schedules.map((item) => (
                  <div key={item.id} className="schedule-item">
                    <input
                      type="checkbox"
                      checked={item.done}
                      onChange={() => updateSchedule(item.id, { done: !item.done })}
                      aria-label={`Mark ${item.name} done`}
                    />
                    <div className="schedule-body">
                      <strong>{item.name}</strong>
                      {(() => {
                        const row = buildActionRegister(report).find((entry) => entry.id === item.id || entry.requirement.toLowerCase().includes(item.name.toLowerCase()));
                        return row ? ` · ${row.status}` : item.description?.startsWith("N/A") ? " · N/A" : item.requiredStatus === "optional" ? " · optional" : item.requiredStatus === "conditional" || !item.required ? ` · ${item.description ?? "conditional"}` : " · required";
                      })()}
                      {item.custom ? " · custom" : ""}
                      {item.suggestedOwner ? ` · suggested owner ${item.suggestedOwner}` : ""}
                      {item.suggestedDueDate ? ` · suggested due ${item.suggestedDueDate}` : item.dueDate ? " · user-assigned due date" : ""}
                      <div className="cite">{item.citation ? citeLabel(item.citation, report) : "Added on this device"}</div>
                      <div className="schedule-fields">
                        <input
                          type="text"
                          value={item.owner}
                          placeholder="Suggested owner: Estimator"
                          onChange={(event) => updateSchedule(item.id, { owner: event.target.value })}
                        />
                        <input
                          type="date"
                          value={item.dueDate}
                          title={item.dueDate ? "User-assigned due date" : "Suggested due date: tender closing"}
                          onChange={(event) => updateSchedule(item.id, { dueDate: event.target.value })}
                        />
                      </div>
                    </div>
                  </div>
                ))
              )}
              <div className="schedule-add">
                <input
                  type="text"
                  value={customName}
                  placeholder="Add custom returnable"
                  onChange={(event) => setCustomName(event.target.value)}
                />
                <button className="btn btn-secondary" type="button" onClick={addCustomReturnable}>
                  Add custom returnable
                </button>
              </div>
            </>
          )}
        </section>

        <section className="card" id="flags">
          <h2>Commercial and contract red flags</h2>
          {locked ? (
            <p className="muted">
              Commercial red flags are available in the full report.
            </p>
          ) : report.redFlags.length === 0 ? (
            <p className="muted">No standard commercial red flags were extracted. Still read the Special Conditions.</p>
          ) : (
            report.redFlags.map((flag) => (
              <article key={flag.id} className={`flag-card flag-${flag.severity}`}>
                <strong>
                  <AlertTriangle size={16} strokeWidth={1.75} />
                  {flag.title}
                  {flag.severity === "high" ? <span className="flag-pill">HIGH</span> : <span className="cite">{flag.severity}</span>}
                  <span className={`finding-badge ${flag.findingClass ?? "commercial"}`}>
                    {findingLabel(flag.findingClass ?? "commercial")}
                  </span>
                </strong>
                <p>{buildActionRegister(report).find((row) => row.id === flag.id)?.finding ?? flag.detail}</p>
                <div className="cite">{(() => {
                  const row = buildActionRegister(report).find((entry) => entry.id === flag.id);
                  return row ? `${row.document} p.${row.page || "?"} ${row.clause}`.trim() : citeLabel(flag.citation, report);
                })()}</div>
              </article>
            ))
          )}
        </section>
      </div>

      {!locked && needsCapabilityStatement(report) ? (
        <section className="card anaxa-card">
          <h2>Capability and experience evidence</h2>
          <p>
            This RFT asks for capability or experience material. Anaxa Capability Statements are
            fixed-price and delivered in 5–7 business days, at A$995 Founding Client Offer (first 3 clients) / A$1,250 standard · No GST charged.
          </p>
          <div className="anaxa-actions">
            <a
              className="btn btn-primary"
              href="https://anaxabids.com.au"
              target="_blank"
              rel="noopener noreferrer"
            >
              Get a Fixed-Price Capability Statement →
            </a>
            <a
              className="anaxa-specimen"
              href="https://anaxabids.com.au/live/redbank-civil"
              target="_blank"
              rel="noopener noreferrer"
            >
              View live specimen (Redbank Civil)
            </a>
          </div>
        </section>
      ) : null}

      {!locked ? (
        <section className="card verification-card" style={{ marginTop: 16 }}>
          <h2>AI-Use & Human Verification Record</h2>
          <p className="muted">
            Record the person who checked this brief against the original RFT. Saved on this device and included in the Executive Brief PDF.
          </p>
          <div className="verification-grid">
            <label>
              Reviewer name
              <input
                type="text"
                value={verification.reviewer}
                onChange={(event) => {
                  const next = { ...verification, reviewer: event.target.value };
                  setVerification(next);
                  saveVerificationRecord(report.id, next);
                  syncVerification(next);
                }}
              />
            </label>
            <label>
              Verification date
              <input
                type="date"
                value={verification.verifiedOn}
                onChange={(event) => {
                  const next = { ...verification, verifiedOn: event.target.value };
                  setVerification(next);
                  saveVerificationRecord(report.id, next);
                  syncVerification(next);
                }}
              />
            </label>
          </div>
          <label>
            Notes
            <textarea
              rows={3}
              value={verification.notes}
              onChange={(event) => {
                const next = { ...verification, notes: event.target.value };
                setVerification(next);
                saveVerificationRecord(report.id, next);
                syncVerification(next);
              }}
            />
          </label>
        </section>
      ) : null}

      {recent.length > 1 ? <RecentSwitcher recent={recent} currentId={report.id} /> : null}

      <p className="cite" style={{ marginTop: 18 }}>
        {report.disclaimer}
      </p>
    </div>
  );
}

function BidDecisionBrief({ report }: { report: AnalysisReport }) {
  const brief = bidDecisionBrief(report);
  return (
    <section className="decision-brief" aria-label="Bid Decision Brief">
      <article className={`card decision-card ${brief.canBidClear ? "ok-card" : brief.canBidOk ? "" : "alert-card"}`}>
        <h2>Can we bid?</h2>
        {brief.canBidOk ? (
          <p className={brief.canBidClear ? "decision-ok" : "decision-check"}>
            {brief.canBidClear ? <CheckCircle2 size={16} strokeWidth={1.75} /> : <AlertTriangle size={16} strokeWidth={1.75} />}
            {brief.canBidMessage}
          </p>
        ) : (
          <>
            <p className="decision-alert">
              <AlertTriangle size={16} strokeWidth={1.75} />
              {brief.canBidMessage}
            </p>
            <ul className="reason-list">
              {brief.hardBlockers.map((blocker) => (
                <li key={blocker}>
                  <AlertTriangle size={16} strokeWidth={1.75} />
                  <span>{blocker}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </article>
      <article className="card decision-card">
        <h2>Should we bid?</h2>
        <ul className="icon-list">
          {brief.shouldBid.map((line) => (
            <li key={line}>
              <CheckCircle2 size={16} strokeWidth={1.75} />
              <span>{line}</span>
            </li>
          ))}
        </ul>
      </article>
      <article className="card decision-card">
        <h2>What do we do next?</h2>
        <ol className="next-actions">
          {brief.nextActions.map((action) => (
            <li key={action}>{action}</li>
          ))}
        </ol>
      </article>
    </section>
  );
}

function ScoreArc({ score, verdict }: { score: number; verdict: Verdict }) {
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (Math.max(0, Math.min(100, score)) / 100) * circumference;
  const color = verdict === "GO" ? "#059669" : verdict === "NO-GO" ? "#DC2626" : "#D97706";
  return (
    <svg className="score-arc" viewBox="0 0 128 128" role="img" aria-label={`Score ${score} out of 100`}>
      <circle cx="64" cy="64" r={radius} fill="none" stroke="#E2E8F0" strokeWidth="10" />
      <circle
        cx="64"
        cy="64"
        r={radius}
        fill="none"
        stroke={color}
        strokeWidth="10"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={offset}
        transform="rotate(-90 64 64)"
      />
      <text x="64" y="60" textAnchor="middle" fontSize="28" fontWeight="700">
        {score}
      </text>
      <text x="64" y="80" textAnchor="middle" fontSize="11" fill="#475569">
        / 100
      </text>
    </svg>
  );
}

function RecentSwitcher({ recent, currentId }: { recent: RecentReport[]; currentId?: string }) {
  return (
    <section className="card recent-list" style={{ marginTop: 16 }}>
      <h3>Recent analyses</h3>
      {recent.map((item) => (
        <a
          key={item.id}
          className={`recent-item ${item.id === currentId ? "on" : ""}`}
          href="/report"
          onClick={() => {
            const raw = localStorage.getItem(`bidcheck-report:${item.id}`);
            if (!raw) return;
            sessionStorage.setItem("bidcheck-report", raw);
            localStorage.setItem("bidcheck-report", raw);
          }}
        >
          <strong className="nums">
            {item.preview ? "Preliminary preview - full report not yet unlocked" : `${item.verdict} · ${item.score}`}
          </strong>
          <span>
            {item.fictionalSample ? "[SAMPLE] " : ""}
            {item.principal} — {item.title}
          </span>
        </a>
      ))}
    </section>
  );
}

function expiryBadge(id: string, profile: SavedCompanyProfile | null) {
  if (!profile) return null;
  const expiry = id === "pl" ? profile.plExpiry : id === "pi" ? profile.piExpiry : id === "wc" ? profile.wcExpiry : "";
  const label = expiryLabel(expiryStatus(expiry));
  if (!label) return null;
  return <em className={label === "EXPIRED" ? "expiry-expired" : "expiry-soon"}>{label}</em>;
}

function citeLabel(
  citation: AnalysisReport["compliance"][number]["citation"],
  report: AnalysisReport,
): string {
  return formatCitation(citation, (report.fileNames?.length ?? 0) > 1);
}

function statusLabel(status: ComplianceStatus, selfReported = false): string {
  if (status === "pass" && selfReported) return "PASS (self-reported)";
  return status.toUpperCase();
}

function findingLabel(findingClass: FindingClass): string {
  return FINDING_CLASS_LABEL[findingClass] ?? findingClass;
}
