"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Clock3,
  FileUp,
  Lock,
  ShieldCheck,
  UploadCloud,
} from "lucide-react";
import {
  loadRecentReports,
  persistReport,
  type RecentReport,
} from "@/lib/profile-storage";
import {
  applyAccountProfile,
  markSessionOverride,
  clearSessionOverride,
  profileForFreshAnalysis,
  profileSourceLabel,
  type ProfileSource,
} from "@/lib/profile-state";
import { savePendingPack } from "@/lib/pending-pack";
import { trackEvent } from "@/lib/analytics";
import {
  UNKNOWN_PROFILE,
  type CompanyProfile,
  type InsuranceLevel,
  type PiLevel,
  type TradeType,
  type TriState,
} from "@/lib/types";
import { MAX_PACK_BYTES, MAX_PACK_FILES } from "@/lib/upload-limits";
import { challengeRanThisSession } from "@/lib/funnel-session";

const TRADES: { id: TradeType; label: string }[] = [
  { id: "civil", label: "Civil" },
  { id: "electrical", label: "Electrical" },
  { id: "earthmoving", label: "Earthmoving" },
  { id: "plumbing", label: "Plumbing" },
  { id: "building", label: "Building" },
  { id: "engineering", label: "Engineering" },
  { id: "labour", label: "Labour hire / workforce services" },
];

const PL_OPTIONS: { id: InsuranceLevel; label: string }[] = [
  { id: "unknown", label: "Unknown" },
  { id: "none", label: "None" },
  { id: "10m", label: "$10M" },
  { id: "20m", label: "$20M" },
  { id: "50m", label: "$50M" },
];

const PI_OPTIONS: { id: PiLevel; label: string }[] = [
  { id: "unknown", label: "Unknown" },
  { id: "none", label: "None" },
  { id: "2m", label: "$2M" },
  { id: "5m", label: "$5M" },
  { id: "10m", label: "$10M+" },
];

const TRI_OPTIONS: { id: TriState; label: string }[] = [
  { id: "unknown", label: "Unknown" },
  { id: "yes", label: "Yes" },
  { id: "no", label: "No" },
];


const LOADING_STEPS = [
  "Extracting PDF pages",
  "Reading the full tender pack",
  "Checking citations and key dates",
  "Preparing the decision brief",
];

type BillingStatus = {
  billing: "demo" | "live";
  entitled: boolean;
  plan: "single" | "monthly" | null;
};

export function HomeApp() {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [profile, setProfile] = useState<CompanyProfile>(UNKNOWN_PROFILE);
  const [profileOpen, setProfileOpen] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [recent, setRecent] = useState<RecentReport[]>([]);
  const [status, setStatus] = useState<BillingStatus | null>(null);
  const [restoreEmail, setRestoreEmail] = useState("");
  const [restoreConfirmation, setRestoreConfirmation] = useState("");
  const [aiPermitted, setAiPermitted] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [profileSource, setProfileSource] = useState<ProfileSource>("default");
  const [accountProfile, setAccountProfile] = useState<CompanyProfile | null>(null);

  useEffect(() => {
    const pricing = document.getElementById("pricing");
    if (!pricing) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        trackEvent("pricing_view", { path: "/" });
        observer.disconnect();
      }
    });
    observer.observe(pricing);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setRecent(loadRecentReports());
    clearSessionOverride();
    setProfile(UNKNOWN_PROFILE);
    setProfileSource("default");
    fetch("/api/auth/me")
      .then((response) => response.json())
      .then((data: { signedIn?: boolean; analysisProfile?: CompanyProfile; profile?: { plLimit?: string } }) => {
        const account = data.signedIn && data.analysisProfile && !data.analysisProfile.profileUnknown ? data.analysisProfile : null;
        setSignedIn(Boolean(data.signedIn));
        setAccountProfile(account);
        const fresh = profileForFreshAnalysis(Boolean(data.signedIn), account);
        setProfile(fresh.source === "account" ? fresh.profile : UNKNOWN_PROFILE);
        setProfileSource(fresh.source);
      })
      .catch(() => undefined);
    fetch("/api/status")
      .then((response) => response.json())
      .then((data: BillingStatus) => setStatus(data))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!busy) return;
    setStep(0);
    const first = window.setTimeout(() => setStep(1), 4000);
    const second = window.setTimeout(() => setStep(2), 20000);
    const third = window.setTimeout(() => setStep(3), 45000);
    return () => {
      window.clearTimeout(first);
      window.clearTimeout(second);
      window.clearTimeout(third);
    };
  }, [busy]);

  const fileLabel = useMemo(() => {
    if (!files.length) return "Drop tender PDFs here, or choose files";
    if (files.length === 1) return `${files[0].name} · ${formatSize(files[0].size)}`;
    return `${files.length} PDFs selected · ${formatSize(files.reduce((sum, file) => sum + file.size, 0))}`;
  }, [files]);

  async function saveSessionToAccount() {
    const current = await fetch("/api/profile").then((response) => response.json());
    const saved = current.profile ?? {};
    const response = await fetch("/api/profile", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...saved,
        trade: profile.tradeType,
        waBased: profile.waBased,
        plLimit: profile.publicLiability,
        piLimit: profile.professionalIndemnity,
        workersComp: profile.workersComp,
        iso9001: profile.iso9001,
        iso45001: profile.iso45001,
      }),
    });
    if (!response.ok) return;
    applyAccountProfile(profile);
    setAccountProfile(profile);
    setProfileSource("account");
  }

  function resetToAccountProfile() {
    if (!accountProfile) return;
    applyAccountProfile(accountProfile);
    setProfile(accountProfile);
    setProfileSource("account");
  }

  function updateLicence(index: number, patch: Partial<{ name: string; jurisdiction: string; expiry?: string }>) {
    const licences = [...(profile.licences ?? [])];
    const current = licences[index] ?? { name: "", jurisdiction: "" };
    licences[index] = { ...current, ...patch };
    update("licences", licences);
  }

  function update<K extends keyof CompanyProfile>(key: K, value: CompanyProfile[K]) {
    setProfile((current) => {
      const next = { ...current, [key]: value };
      markSessionOverride(next, signedIn);
      setProfileSource(signedIn ? "session" : "local");
      return next;
    });
  }

  function takeFiles(list: FileList | File[] | undefined) {
    setError(null);
    if (!list || list.length === 0) return;
    const incoming = [...list];
    const next = [...files];
    for (const file of incoming) {
      if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
        setError("Upload PDF files only.");
        return;
      }
      if (!next.some((existing) => existing.name === file.name && existing.size === file.size)) next.push(file);
    }
    if (next.length > MAX_PACK_FILES) {
      setError("Upload up to 12 PDFs in one tender pack.");
      return;
    }
    if (next.reduce((sum, file) => sum + file.size, 0) > MAX_PACK_BYTES) {
      setError("The tender pack must be 50 MB or smaller in total.");
      return;
    }
    setFiles(next);
    void savePendingPack(next, profile).catch(() => undefined);
  }

  function removeFile(name: string, size: number) {
    setFiles((current) => current.filter((file) => !(file.name === name && file.size === size)));
  }

  async function runUpload() {
    if (!files.length) {
      fileInput.current?.click();
      return;
    }
    if (!aiPermitted) {
      setError("Confirm the tender issuer permits external AI processing before uploading.");
      return;
    }
    trackEvent("upload_preview", { path: "/" });
    setBusy(true);
    setError(null);
    try {
      await savePendingPack(files, profile);
      const form = new FormData();
      files.forEach((file) => form.append("files", file));
      form.set("profile", JSON.stringify(profile));
      const response = await fetch("/api/analyse", { method: "POST", body: form });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Analysis failed.");
      persistReport(data.report);
      clearSessionOverride();
      router.push("/report");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Analysis failed.");
    } finally {
      setBusy(false);
    }
  }

  async function checkout(plan: "single" | "monthly") {
    trackEvent("checkout_click", { path: "/", plan });
    if (challengeRanThisSession()) trackEvent("challenge_to_checkout", { path: "/", plan });
    setError(null);
    setNote(null);
    const response = await fetch("/api/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ plan }),
    });
    const data = await response.json();
    if (data.demo) {
      setNote(data.message);
      document.getElementById("pricing-note")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (data.url) {
      window.location.href = data.url;
      return;
    }
    setError(data.error || "Checkout could not start.");
  }

  async function restoreAccess() {
    setError(null);
    setNote(null);
    const response = await fetch("/api/billing/restore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: restoreEmail, confirmation: restoreConfirmation }),
    });
    const data = await response.json();
    if (data.demo) {
      setNote(data.message);
      return;
    }
    if (!response.ok) {
      setError(data.error || "Access could not be restored.");
      return;
    }
    setNote(
      data.plan === "monthly"
        ? "Monthly access restored on this device."
        : data.credits === 0
          ? "This single-tender payment was found, and that analysis credit has already been used."
          : "Single-tender access restored on this device.",
    );
    setStatus((current) => (current ? { ...current, entitled: true, plan: data.plan } : current));
  }

  async function manageSubscription() {
    setError(null);
    setNote(null);
    const response = await fetch("/api/billing/portal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: restoreEmail, confirmation: restoreConfirmation }),
    });
    const data = await response.json();
    if (data.demo) {
      setNote(data.message);
      return;
    }
    if (data.url) {
      window.location.href = data.url;
      return;
    }
    setError(data.error || "The billing portal could not be opened.");
  }

  function openRecent(id: string) {
    const raw = localStorage.getItem(`bidcheck-report:${id}`);
    if (!raw) return;
    sessionStorage.setItem("bidcheck-report", raw);
    localStorage.setItem("bidcheck-report", raw);
    router.push("/report");
  }

  return (
    <>
      <section className="hero">
        <div className="wrap hero-grid">
          <div className="hero-copy">
            <p className="eyebrow">WA & Australian tender intelligence</p>
            <h1>Check the tender before you spend days pricing it.</h1>
            <p className="lead">
              A missed mandatory requirement can waste estimating days, make the bid non-conforming, or leave onerous terms unpriced. BidCheck is a second check. It does not replace reading the documents.
            </p>
            <p>
              <Link className="btn btn-primary" href="/challenge" onClick={() => trackEvent("challenge_start", { path: "/" })}>
                Try the free Tender Risk Challenge
              </Link>
            </p>
            {status?.entitled ? null : (
            <p className="price-privacy-strip hero-strip">
              Free sample & score preview on upload · Unlock full brief for A$79 single tender or A$99/mo (AUD, no GST) · PDFs never stored
            </p>
            )}
            <ul className="trust-list">
              <li>
                <ShieldCheck size={18} strokeWidth={1.75} />
                <span>Built for WALGA, Tenders WA, AS 2124 and AS 4000 RFTs</span>
              </li>
              <li>
                <Lock size={18} strokeWidth={1.75} />
                <span>In-memory processing with zero PDF storage</span>
              </li>
              <li>
                <Clock3 size={18} strokeWidth={1.75} />
                <span>Under 2 minutes from PDF to Go/No-Go brief</span>
              </li>
            </ul>
          </div>

          <div className="workspace" id="workspace">
            <h2>Analyse a tender</h2>
            <p className="muted">First scan: upload the RFT, schedules and addenda together, then check every citation against the PDF and the buyer portal.</p>
            <p className="muted">
              Up to 12 PDFs, 50 MB combined. PDFs are processed in memory and never stored on our servers. When AI analysis is active, extracted tender text is sent over TLS to Anthropic solely for analysis and is not used for training.
            </p>
            <label
              className={`dropzone ${drag ? "active" : ""}`}
              onDragOver={(event) => {
                event.preventDefault();
                setDrag(true);
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDrag(false);
                takeFiles(event.dataTransfer.files);
              }}
            >
              <span className="dropzone-icon">
                {files.length ? <FileUp size={20} strokeWidth={1.75} /> : <UploadCloud size={20} strokeWidth={1.75} />}
              </span>
              <span className="pdf-badge">PDF</span>
              <strong>{fileLabel}</strong>
              <p>
                {files.length
                  ? "Ready to analyse. PDFs stay in memory and are never stored."
                  : "PDF only. Add the RFT, returnable schedules and addenda together."}
              </p>
              <input
                ref={fileInput}
                id="rft-file"
                type="file"
                accept="application/pdf,.pdf"
                multiple
                hidden
                onChange={(event) => {
                  takeFiles(event.target.files ?? undefined);
                  event.target.value = "";
                }}
              />
            </label>
            {files.length ? (
              <ul className="file-chips">
                {files.map((file) => (
                  <li key={`${file.name}-${file.size}`} className="file-chip">
                    <span>
                      {file.name} · {formatSize(file.size)}
                    </span>
                    <button type="button" onClick={() => removeFile(file.name, file.size)} aria-label={`Remove ${file.name}`}>
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}

            <div className="profile">
              <button
                type="button"
                className="profile-bar"
                onClick={() => setProfileOpen((open) => !open)}
                aria-expanded={profileOpen}
              >
                <span>
                  <strong className="profile-source">{signedIn && profileSource === "default" ? "No saved profile yet" : profileSourceLabel(profileSource)}</strong>
                  {" · "}
                  {profileSummary(profile)}
                </span>
                <em>{profileOpen ? "Hide" : "Edit"}</em>
              </button>
              {signedIn && profileSource === "session" ? (
                <p className="profile-override-actions">
                  <button type="button" onClick={() => void saveSessionToAccount()}>
                    Save to account
                  </button>
                  <button type="button" onClick={() => resetToAccountProfile()}>
                    Reset to saved account profile
                  </button>
                </p>
              ) : null}
              {profileOpen ? (
                <div className="profile-panel">
                  <div className="chip-row">
                    {TRADES.map((trade) => (
                      <button
                        key={trade.id}
                        type="button"
                        className={`chip ${profile.tradeType === trade.id ? "on" : ""}`}
                        aria-pressed={profile.tradeType === trade.id}
                        onClick={() => update("tradeType", trade.id)}
                      >
                        {trade.label}
                      </button>
                    ))}
                  </div>
                  <label>
                    ABN
                    <input value={profile.abn ?? ""} onChange={(event) => update("abn", event.target.value)} />
                  </label>
                  <label>
                    Assessment date
                    <input type="date" value={profile.assessmentDate ?? ""} onChange={(event) => update("assessmentDate", event.target.value)} />
                  </label>
                  <label>
                    Operating jurisdictions
                    <input value={profile.operatingJurisdictions ?? ""} onChange={(event) => update("operatingJurisdictions", event.target.value)} />
                  </label>
                  <label>
                    Licence jurisdiction
                    <input value={profile.licenceJurisdiction ?? ""} onChange={(event) => update("licenceJurisdiction", event.target.value)} />
                  </label>
                  <label>
                    Performance security capacity
                    <input value={profile.performanceSecurityCapacity ?? ""} onChange={(event) => update("performanceSecurityCapacity", event.target.value)} />
                  </label>
                  <label>
                    Other competencies / licences
                    <input value={profile.otherCompetencies ?? ""} onChange={(event) => update("otherCompetencies", event.target.value)} />
                  </label>
                  <label>
                    Workers compensation jurisdiction
                    <input value={profile.workersCompJurisdiction ?? ""} onChange={(event) => update("workersCompJurisdiction", event.target.value)} />
                  </label>
                  <div className="licence-rows">
                    <strong>Licences</strong>
                    {(profile.licences ?? []).map((licence, index) => (
                      <div key={index} className="licence-row">
                        <input
                          aria-label={`Licence ${index + 1} name`}
                          value={licence.name}
                          onChange={(event) => updateLicence(index, { name: event.target.value })}
                        />
                        <input
                          aria-label={`Licence ${index + 1} jurisdiction`}
                          value={licence.jurisdiction}
                          onChange={(event) => updateLicence(index, { jurisdiction: event.target.value })}
                        />
                        <input
                          aria-label={`Licence ${index + 1} expiry`}
                          type="date"
                          value={licence.expiry ?? ""}
                          onChange={(event) => updateLicence(index, { expiry: event.target.value || undefined })}
                        />
                        <button type="button" onClick={() => update("licences", (profile.licences ?? []).filter((_, itemIndex) => itemIndex !== index))}>
                          Remove
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => update("licences", [...(profile.licences ?? []), { name: "", jurisdiction: "" }])}
                    >
                      Add licence
                    </button>
                  </div>
                  <label>
                    Company name
                    <input
                      value={profile.companyName ?? ""}
                      onChange={(event) => update("companyName", event.target.value)}
                    />
                  </label>
                  <label>
                    Experience
                    <input
                      value={profile.experience ?? ""}
                      onChange={(event) => update("experience", event.target.value)}
                    />
                  </label>
                  <label>
                    Capacity
                    <input
                      value={profile.capacity ?? ""}
                      onChange={(event) => update("capacity", event.target.value)}
                    />
                  </label>
                  <TriSelect
                    label="WA-based"
                    value={profile.waBasedStatus ?? (profile.profileUnknown ? "unknown" : profile.waBased ? "yes" : "no")}
                    onChange={(value) => {
                      update("waBasedStatus", value);
                      update("waBased", value === "yes");
                    }}
                  />
                  <TriSelect
                    label="ISO 9001"
                    value={profile.iso9001Status ?? (profile.profileUnknown ? "unknown" : profile.iso9001 ? "yes" : "no")}
                    onChange={(value) => {
                      update("iso9001Status", value);
                      update("iso9001", value === "yes");
                    }}
                  />
                  <TriSelect
                    label="ISO 14001"
                    value={profile.iso14001Status ?? "unknown"}
                    onChange={(value) => {
                      update("iso14001Status", value);
                      update("iso14001", value === "yes");
                    }}
                  />
                  <TriSelect
                    label="ISO 45001"
                    value={profile.iso45001Status ?? (profile.profileUnknown ? "unknown" : profile.iso45001 ? "yes" : "no")}
                    onChange={(value) => {
                      update("iso45001Status", value);
                      update("iso45001", value === "yes");
                    }}
                  />
                  <TriSelect
                    label="Electrical licence"
                    value={profile.electricalLicenceStatus ?? (profile.profileUnknown ? "unknown" : profile.electricalLicence ? "yes" : "no")}
                    onChange={(value) => {
                      update("electricalLicenceStatus", value);
                      update("electricalLicence", value === "yes");
                    }}
                  />
                  <label>
                    Electrical licence expiry
                    <input
                      type="date"
                      value={profile.electricalLicenceExpiry ?? ""}
                      onChange={(event) => update("electricalLicenceExpiry", event.target.value)}
                    />
                  </label>
                  <TriSelect
                    label="Workers compensation"
                    value={profile.workersCompStatus ?? (profile.profileUnknown ? "unknown" : profile.workersComp ? "yes" : "no")}
                    onChange={(value) => {
                      update("workersCompStatus", value);
                      update("workersComp", value === "yes");
                    }}
                  />
                  <label>
                    Workers compensation expiry
                    <input type="date" value={profile.wcExpiry ?? ""} onChange={(event) => update("wcExpiry", event.target.value)} />
                  </label>
                  <TriSelect
                    label="Mandatory site visit attended"
                    value={profile.siteVisitStatus ?? "unknown"}
                    onChange={(value) => {
                      update("siteVisitStatus", value);
                      update("siteVisitAttended", value === "yes");
                    }}
                  />
                  <TriSelect
                    label="Motor vehicle / plant insurance"
                    value={profile.motorVehiclePlantStatus ?? "unknown"}
                    onChange={(value) => update("motorVehiclePlantStatus", value)}
                  />
                  <label>
                    Motor vehicle / plant limit
                    <input
                      value={profile.motorVehiclePlant ?? ""}
                      onChange={(event) => update("motorVehiclePlant", event.target.value)}
                    />
                  </label>
                  <div className="segmented" role="group" aria-label="Public liability cover">
                    <span>Public liability</span>
                    {PL_OPTIONS.map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        className={profile.publicLiability === option.id ? "on" : ""}
                        aria-pressed={profile.publicLiability === option.id}
                        onClick={() => {
                          update("publicLiability", option.id);
                          update("profileUnknown", option.id === "unknown");
                        }}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                  <div className="segmented" role="group" aria-label="Professional indemnity limit">
                    <span>Professional indemnity</span>
                    {PI_OPTIONS.map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        className={profile.professionalIndemnity === option.id ? "on" : ""}
                        aria-pressed={profile.professionalIndemnity === option.id}
                        onClick={() => update("professionalIndemnity", option.id)}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                  <label>
                    Public liability expiry
                    <input type="date" value={profile.plExpiry ?? ""} onChange={(event) => update("plExpiry", event.target.value)} />
                  </label>
                  <label>
                    Professional indemnity expiry
                    <input type="date" value={profile.piExpiry ?? ""} onChange={(event) => update("piExpiry", event.target.value)} />
                  </label>
                </div>
              ) : null}
            </div>

            <label className="ai-consent">
              <input
                type="checkbox"
                checked={aiPermitted}
                onChange={(event) => setAiPermitted(event.target.checked)}
              />
              <span>
                I confirm the tender issuer permits external AI processing of these documents (text is sent over TLS to Anthropic solely for analysis and never stored or used for training).
              </span>
            </label>
            <p className="muted ai-consent-help">
              Restricted or confidential tender?{" "}
              <Link href="/wa-rft-compliance-checklist">Use the no-upload WA RFT Checklist</Link> or{" "}
              <Link href="/sample">try the free sample</Link>.
            </p>

            <div className="workspace-actions">
              <button className="btn btn-primary" type="button" onClick={() => void runUpload()} disabled={busy}>
                {files.length ? "Check my tender →" : "Check my tender"}
              </button>
              <Link className="btn btn-secondary" href="/sample">
                Try free sample
              </Link>
            </div>
            {status?.entitled ? null : (
            <p className="price-privacy-strip">
              Free sample & score preview on upload · Unlock full brief for A$79 single tender or A$99/mo (AUD, no GST) · PDFs never stored
            </p>
            )}
            {busy ? (
              <div className="loading" role="status">
                <span className="spinner" aria-hidden="true" />
                <ol className="load-steps">
                  {LOADING_STEPS.map((label, index) => (
                    <li key={label} className={index === step ? "on" : index < step ? "done" : ""}>
                      {index + 1}. {label}
                    </li>
                  ))}
                </ol>
              </div>
            ) : null}
            {error ? <div className="alert">{error}</div> : null}
            {recent.length ? (
              <div className="recent-list">
                <h3>Recent analyses</h3>
                {recent.map((item) => (
                  <button key={item.id} type="button" className="recent-item" onClick={() => openRecent(item.id)}>
                    <strong className="nums">
                      {item.preview ? "Preliminary preview - full report not yet unlocked" : `${item.verdict} · ${item.score}`}
                    </strong>
                    <span>
                      {item.fictionalSample ? "[SAMPLE] " : ""}
                      {item.principal} — {item.title}
                      {item.preview ? " · preview" : ""}
                    </span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <h2>What estimators actually take into the bid meeting</h2>
          <div className="cards-3">
            <article className="card">
              <h3>Go / No-Go scorecard</h3>
              <p className="muted">A 0–100 score, GO / CONDITIONAL / NO-GO badge, and the blockers that should stop a bid.</p>
            </article>
            <article className="card">
              <h3>Compliance matrix</h3>
              <p className="muted">Licences, $10M/$20M PL, Workers Comp, PI, ISO, ABN and WA Buy Local, with page references.</p>
            </article>
            <article className="card">
              <h3>Returnables and red flags</h3>
              <p className="muted">A checkable schedule list plus LDs, retention, AS 4000 / AS 2124 and indemnity warnings.</p>
            </article>
          </div>
          <p className="muted" style={{ marginTop: 16 }}>
            <Link href="/wa-rft-compliance-checklist">WA RFT Checklist</Link>
          </p>
        </div>
      </section>

      <section className="section" id="pricing" style={{ paddingTop: 0 }}>
        <div className="wrap">
          <h2>Straightforward pricing</h2>
          <p className="muted">Pay per tender, or keep the bench moving with unlimited monthly analyses. AUD · No GST charged.</p>
          <p className="muted">
            The monthly plan pays off when you price more than one tender: the saved company profile, addendum comparison, action tracking, unlimited scans and weekly tender alerts stay with the account. A single scan is A$79 when you only need one pack checked.
          </p>
          <p className="muted">No GST charged — not currently registered for GST · ABN 32 699 029 591</p>
          <div className="price-grid">
            <article className="card">
              <h3>Single Tender</h3>
              <div className="price">A$79</div>
              <p className="muted">AUD · No GST charged · one uploaded RFT analysis</p>
              <ul className="feature-list">
                <li><Check size={16} strokeWidth={1.75} /> Full Go/No-Go brief for one uploaded RFT</li>
                <li><Check size={16} strokeWidth={1.75} /> Compliance matrix, citations and exports</li>
                <li><Check size={16} strokeWidth={1.75} /> Restore on another device with the payment reference</li>
              </ul>
              <button className="btn btn-secondary" type="button" onClick={() => void checkout("single")}>
                Buy one tender
              </button>
            </article>
            <article className="card featured">
              <span className="popular-pill">Most Popular</span>
              <h3>Unlimited Monthly</h3>
              <div className="price">A$99/mo</div>
              <p className="muted">AUD · No GST charged · unlimited uploaded tenders for teams pricing every week</p>
              <ul className="feature-list">
                <li><Check size={16} strokeWidth={1.75} /> Unlimited uploaded RFT analyses</li>
                <li><Check size={16} strokeWidth={1.75} /> AI briefing notes, schedules and red flags</li>
                <li><Check size={16} strokeWidth={1.75} /> Manage the subscription from any device</li>
                <li><Check size={16} strokeWidth={1.75} /> Weekly WA Tender Alerts and saved My Tenders workspace</li>
              </ul>
              <button className="btn btn-primary" type="button" onClick={() => void checkout("monthly")}>
                Start monthly
              </button>
            </article>
          </div>
          <div className="billing-tools card">
            <h3>Already paid?</h3>
            <p className="muted">
              Restore access with the email used at checkout and your Stripe receipt or payment reference.
              Need help? Email{" "}
              <a href="mailto:support@bidcheck.au">support@bidcheck.au</a>.
            </p>
            <div className="restore-row">
              <input
                type="email"
                inputMode="email"
                autoComplete="email"
                placeholder="Checkout email"
                aria-label="Checkout email"
                value={restoreEmail}
                onChange={(event) => setRestoreEmail(event.target.value)}
              />
              <input
                type="text"
                autoComplete="off"
                placeholder="Stripe receipt or payment reference"
                aria-label="Stripe receipt or payment reference"
                value={restoreConfirmation}
                onChange={(event) => setRestoreConfirmation(event.target.value)}
              />
              <button className="btn btn-secondary" type="button" onClick={() => void restoreAccess()}>
                Restore Access
              </button>
              <button className="btn btn-primary" type="button" onClick={() => void manageSubscription()}>
                Manage Subscription
              </button>
            </div>
            <p className="muted restore-help">Found in your Stripe email receipt (or post-checkout confirmation).</p>
            {status?.billing === "live" && status.entitled ? (
              <p className="ok">Paid access is active on this device{status.plan ? ` · ${status.plan}` : ""}.</p>
            ) : null}
          </div>
          {note ? (
            <div className="ok" id="pricing-note">
              {note}
            </div>
          ) : (
            <div id="pricing-note" />
          )}
        </div>
      </section>
    </>
  );
}

function TriSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: TriState;
  onChange: (value: TriState) => void;
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(event) => onChange(event.target.value as TriState)}>
        {TRI_OPTIONS.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function profileSummary(profile: CompanyProfile): string {
  const trade = TRADES.find((item) => item.id === profile.tradeType)?.label ?? "Trade";
  const location = profile.waBasedStatus === "unknown" || profile.profileUnknown ? "Unknown" : profile.waBased ? "WA" : "Not WA";
  const pl =
    profile.publicLiability === "unknown"
      ? "PL unknown"
      : profile.publicLiability === "none"
      ? "No PL"
      : `${profile.publicLiability === "50m" ? "$50M" : profile.publicLiability === "20m" ? "$20M" : "$10M"} PL`;
  const wc = profile.workersCompStatus === "unknown" || profile.profileUnknown ? "WC unknown" : profile.workersComp ? "Workers Comp" : "No Workers Comp";
  const pi =
    profile.professionalIndemnity === "unknown"
      ? "PI unknown"
      : profile.professionalIndemnity === "none"
      ? "No PI"
      : `${profile.professionalIndemnity === "10m" ? "$10M+" : profile.professionalIndemnity === "5m" ? "$5M" : "$2M"} PI`;
  return `${trade} · ${location} · ${pl} · ${pi} · ${wc}`;
}

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
