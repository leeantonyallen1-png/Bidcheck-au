"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import {
  EMPTY_COMPANY_PROFILE,
  credentialSummary,
  type SavedCompanyProfile,
} from "@/lib/account-profile";
import { expiryLabel, expiryStatus } from "@/lib/expiry";
import { applyAccountProfile, cacheAccountProfile, clearAccountTiedState } from "@/lib/profile-state";
import { trackEvent } from "@/lib/analytics";
import { companyProfileToAnalysis } from "@/lib/account-profile";

const REGIONS = [
  "Perth Metro",
  "Peel",
  "South West",
  "Pilbara",
  "Goldfields-Esperance",
  "Mid West",
  "Great Southern",
  "Kimberley",
  "Wheatbelt",
];

const TRADES = ["civil", "electrical", "earthmoving", "plumbing", "building", "engineering", "other"];

export function AccountApp() {
  const [email, setEmail] = useState<string | null>(null);
  const [plan, setPlan] = useState<string | null>(null);
  const [db, setDb] = useState(true);
  const [profile, setProfile] = useState<SavedCompanyProfile>(EMPTY_COMPANY_PROFILE);
  const [alerts, setAlerts] = useState({ enabled: false, regions: [] as string[], trades: [] as string[], keywords: "" });
  const [loginEmail, setLoginEmail] = useState("");
  const [code, setCode] = useState("");
  const [receiptEmail, setReceiptEmail] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    const response = await fetch("/api/auth/me");
    const data = await response.json();
    setDb(data.db !== false);
    if (data.signedIn) {
      setEmail(data.email);
      setPlan(data.plan);
      if (data.profile) {
        setProfile({
          ...EMPTY_COMPANY_PROFILE,
          ...data.profile,
          licences: data.profile.licences ?? [],
          insurances: data.profile.insurances ?? [],
          prequalificationRows: data.profile.prequalificationRows ?? [],
        });
        cacheAccountProfile(companyProfileToAnalysis(data.profile));
        if (localStorage.getItem("bidcheck_profile_session_override") !== "1") {
          applyAccountProfile(companyProfileToAnalysis(data.profile));
        }
      }
      if (data.alerts) setAlerts(data.alerts);
    } else {
      setEmail(null);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function requestCode() {
    setError(null);
    const response = await fetch("/api/auth/request-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: loginEmail }),
    });
    const data = await response.json();
    if (!response.ok) setError(data.error || "Could not send a sign-in code.");
    else setMessage(data.message);
  }

  async function verifyCode() {
    setError(null);
    const response = await fetch("/api/auth/verify-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: loginEmail, code }),
    });
    const data = await response.json();
    if (!response.ok) setError(data.error || "Could not verify that code.");
    else {
      trackEvent("account_signin", { path: "/account" });
      setMessage("Signed in.");
      await refresh();
    }
  }

  async function stripeSignIn() {
    setError(null);
    const response = await fetch("/api/auth/stripe-signin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: receiptEmail, confirmation }),
    });
    const data = await response.json();
    if (!response.ok) setError(data.error || "Stripe sign-in failed.");
    else {
      trackEvent("account_signin", { path: "/account" });
      setMessage("Signed in with your Stripe receipt.");
      await refresh();
    }
  }

  async function saveCompany() {
    setError(null);
    const response = await fetch("/api/profile", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(profile),
    });
    const data = await response.json();
    if (!response.ok) setError(data.error || "Profile could not be saved.");
    else {
      applyAccountProfile(companyProfileToAnalysis(profile));
      setMessage("Company profile saved.");
    }
  }

  async function saveAlerts() {
    const response = await fetch("/api/alerts", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(alerts),
    });
    const data = await response.json();
    if (!response.ok) setError(data.error || "Alert preferences could not be saved.");
    else setMessage("Weekly WA Tender Alerts preferences saved.");
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    clearAccountTiedState();
    setEmail(null);
    setMessage("Signed out.");
  }

  async function deleteAccount() {
    if (!window.confirm("Delete this account and every saved tender, profile, and alert preference?")) return;
    const response = await fetch("/api/auth/account", { method: "DELETE" });
    if (response.ok) {
      setEmail(null);
      setMessage("Account deleted.");
    }
  }

  return (
    <div className="wrap account-page">
      <p className="eyebrow">BidCheck AU</p>
      <h1>Account</h1>
      <p className="muted">
        Raw RFT PDFs are processed in memory and never stored. Only your structured tender briefs and checklist progress are saved here until you delete them.
      </p>
      {!db ? <div className="alert">Account storage is not connected on this environment. Sample and upload preview still work without signing in.</div> : null}
      {message ? <div className="ok">{message}</div> : null}
      {error ? <div className="alert">{error}</div> : null}

      {!email ? (
        <div className="account-grid">
          <section className="card">
            <h2>Email sign-in code</h2>
            <label>
              Email
              <input value={loginEmail} onChange={(event) => setLoginEmail(event.target.value)} />
            </label>
            <button className="btn btn-secondary" type="button" onClick={() => void requestCode()}>
              Send 6-digit code
            </button>
            <label>
              6-digit code
              <input value={code} onChange={(event) => setCode(event.target.value)} inputMode="numeric" />
            </label>
            <button className="btn btn-primary" type="button" onClick={() => void verifyCode()}>
              Verify code
            </button>
          </section>
          <section className="card">
            <h2>Stripe receipt sign-in</h2>
            <p className="muted">Instant sign-in for paying customers. Use the checkout email and the Stripe receipt or payment reference.</p>
            <label>
              Checkout email
              <input value={receiptEmail} onChange={(event) => setReceiptEmail(event.target.value)} />
            </label>
            <label>
              Stripe receipt or payment reference
              <input value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
            </label>
            <button className="btn btn-primary" type="button" onClick={() => void stripeSignIn()}>
              Sign in with Stripe receipt
            </button>
          </section>
        </div>
      ) : (
        <>
          <section className="card">
            <h2>Signed in</h2>
            <p>{email}</p>
            <p className="muted">{plan ? `Active plan: ${plan}` : "No active Stripe plan on this browser yet."}</p>
            <div className="guide-actions">
              <Link className="btn btn-secondary" href="/tenders">
                My Tenders
              </Link>
              <button className="btn btn-line" type="button" onClick={() => void logout()}>
                Sign out
              </button>
            </div>
          </section>

          <section className="card">
            <h2>Company profile</h2>
            <div className="account-form">
              <label>Company name<input value={profile.companyName} onChange={(event) => setProfile({ ...profile, companyName: event.target.value })} /></label>
              <label>ABN<input value={profile.abn} onChange={(event) => setProfile({ ...profile, abn: event.target.value })} /></label>
              <label>ACN<input value={profile.acn} onChange={(event) => setProfile({ ...profile, acn: event.target.value })} /></label>
              <label>
                Primary trade
                <select value={profile.trade} onChange={(event) => setProfile({ ...profile, trade: event.target.value as SavedCompanyProfile["trade"] })}>
                  {TRADES.map((trade) => (
                    <option key={trade} value={trade}>{trade}</option>
                  ))}
                </select>
              </label>
              <label>
                State
                <input value={profile.state} onChange={(event) => setProfile({ ...profile, state: event.target.value })} />
              </label>
              <label className="check-line">
                <input type="checkbox" checked={profile.waBased} onChange={(event) => setProfile({ ...profile, waBased: event.target.checked })} />
                WA-based
              </label>
              <label>
                Public Liability limit
                <select value={profile.plLimit} onChange={(event) => setProfile({ ...profile, plLimit: event.target.value as SavedCompanyProfile["plLimit"] })}>
                  <option value="none">None</option>
                  <option value="10m">$10M</option>
                  <option value="20m">$20M</option>
                  <option value="50m">$50M</option>
                </select>
              </label>
              <ExpiryField label="PL expiry date" value={profile.plExpiry} onChange={(plExpiry) => setProfile({ ...profile, plExpiry })} />
              <label>
                Professional Indemnity limit
                <select value={profile.piLimit} onChange={(event) => setProfile({ ...profile, piLimit: event.target.value as SavedCompanyProfile["piLimit"] })}>
                  <option value="none">None</option>
                  <option value="2m">$2M</option>
                  <option value="5m">$5M</option>
                  <option value="10m">$10M+</option>
                </select>
              </label>
              <ExpiryField label="PI expiry date" value={profile.piExpiry} onChange={(piExpiry) => setProfile({ ...profile, piExpiry })} />
              <label className="check-line">
                <input type="checkbox" checked={profile.workersComp} onChange={(event) => setProfile({ ...profile, workersComp: event.target.checked })} />
                WA Statutory Workers Compensation
              </label>
              <ExpiryField label="WC expiry date" value={profile.wcExpiry} onChange={(wcExpiry) => setProfile({ ...profile, wcExpiry })} />
              <label>Plant / contract works<input value={profile.plantLimit} onChange={(event) => setProfile({ ...profile, plantLimit: event.target.value })} /></label>
              <label>Licences<textarea value={profile.licencesNotes} onChange={(event) => setProfile({ ...profile, licencesNotes: event.target.value })} /></label>
              <RegisterBlock
                title="Licence register"
                addLabel="Add licence"
                onAdd={() => setProfile({ ...profile, licences: [...profile.licences, { kind: "", number: "", expiry: "" }] })}
              >
                {profile.licences.map((licence, index) => (
                  <div className="register-row" key={`licence-${index}`}>
                    <label>Licence kind<input value={licence.kind} onChange={(event) => setProfile({ ...profile, licences: profile.licences.map((item, itemIndex) => itemIndex === index ? { ...item, kind: event.target.value } : item) })} /></label>
                    <label>Licence number<input value={licence.number} onChange={(event) => setProfile({ ...profile, licences: profile.licences.map((item, itemIndex) => itemIndex === index ? { ...item, number: event.target.value } : item) })} /></label>
                    <ExpiryField label="Licence expiry" value={licence.expiry} onChange={(expiry) => setProfile({ ...profile, licences: profile.licences.map((item, itemIndex) => itemIndex === index ? { ...item, expiry } : item) })} />
                    <button className="btn btn-line" type="button" onClick={() => setProfile({ ...profile, licences: profile.licences.filter((_, itemIndex) => itemIndex !== index) })}>Remove</button>
                  </div>
                ))}
              </RegisterBlock>
              <RegisterBlock
                title="Insurance register"
                addLabel="Add insurance"
                onAdd={() => setProfile({ ...profile, insurances: [...profile.insurances, { kind: "", limit: "", expiry: "" }] })}
              >
                {profile.insurances.map((insurance, index) => (
                  <div className="register-row" key={`insurance-${index}`}>
                    <label>Insurance kind<input value={insurance.kind} onChange={(event) => setProfile({ ...profile, insurances: profile.insurances.map((item, itemIndex) => itemIndex === index ? { ...item, kind: event.target.value } : item) })} /></label>
                    <label>Limit<input value={insurance.limit} onChange={(event) => setProfile({ ...profile, insurances: profile.insurances.map((item, itemIndex) => itemIndex === index ? { ...item, limit: event.target.value } : item) })} /></label>
                    <ExpiryField label="Insurance expiry" value={insurance.expiry} onChange={(expiry) => setProfile({ ...profile, insurances: profile.insurances.map((item, itemIndex) => itemIndex === index ? { ...item, expiry } : item) })} />
                    <button className="btn btn-line" type="button" onClick={() => setProfile({ ...profile, insurances: profile.insurances.filter((_, itemIndex) => itemIndex !== index) })}>Remove</button>
                  </div>
                ))}
              </RegisterBlock>
              <RegisterBlock
                title="Prequalification register"
                addLabel="Add prequalification"
                onAdd={() => setProfile({ ...profile, prequalificationRows: [...profile.prequalificationRows, { name: "", reference: "", expiry: "" }] })}
              >
                {profile.prequalificationRows.map((row, index) => (
                  <div className="register-row" key={`prequal-${index}`}>
                    <label>Prequalification<input value={row.name} onChange={(event) => setProfile({ ...profile, prequalificationRows: profile.prequalificationRows.map((item, itemIndex) => itemIndex === index ? { ...item, name: event.target.value } : item) })} /></label>
                    <label>Reference<input value={row.reference} onChange={(event) => setProfile({ ...profile, prequalificationRows: profile.prequalificationRows.map((item, itemIndex) => itemIndex === index ? { ...item, reference: event.target.value } : item) })} /></label>
                    <ExpiryField label="Prequalification expiry" value={row.expiry} onChange={(expiry) => setProfile({ ...profile, prequalificationRows: profile.prequalificationRows.map((item, itemIndex) => itemIndex === index ? { ...item, expiry } : item) })} />
                    <button className="btn btn-line" type="button" onClick={() => setProfile({ ...profile, prequalificationRows: profile.prequalificationRows.filter((_, itemIndex) => itemIndex !== index) })}>Remove</button>
                  </div>
                ))}
              </RegisterBlock>
              <label>Certifications<input value={profile.certifications} onChange={(event) => setProfile({ ...profile, certifications: event.target.value })} /></label>
              <label>Standard exclusions<textarea value={profile.standardExclusions} onChange={(event) => setProfile({ ...profile, standardExclusions: event.target.value })} /></label>
              <label>Capacity<input value={profile.capacity} onChange={(event) => setProfile({ ...profile, capacity: event.target.value })} placeholder="Plant, crew size or annual turnover" /></label>
              <label>Experience and competencies<textarea value={profile.experience} onChange={(event) => setProfile({ ...profile, experience: event.target.value })} placeholder="Relevant contracts, competencies and exclusions" /></label>
              <p className="muted">Leave a field blank if you do not know it yet. Blank insurance or licence fields are treated as unknown, not as held.</p>
              <label className="check-line"><input type="checkbox" checked={profile.iso9001} onChange={(event) => setProfile({ ...profile, iso9001: event.target.checked })} /> ISO 9001</label>
              <label className="check-line"><input type="checkbox" checked={profile.iso45001} onChange={(event) => setProfile({ ...profile, iso45001: event.target.checked })} /> ISO 45001</label>
              <label className="check-line"><input type="checkbox" checked={profile.iso14001} onChange={(event) => setProfile({ ...profile, iso14001: event.target.checked })} /> ISO 14001</label>
            </div>
            <div className="guide-actions">
              <button className="btn btn-primary" type="button" onClick={() => void saveCompany()}>Save company profile</button>
              <button
                className="btn btn-secondary"
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(credentialSummary(profile));
                  setMessage("Pre-qual credentials copied.");
                }}
              >
                Copy Pre-Qual Credentials
              </button>
            </div>
          </section>

          <section className="card">
            <h2>Weekly WA Tender Alerts</h2>
            <p className="muted">Included with A$99/mo Unlimited — receive 1–3 curated public WA council and Tenders WA RFTs matched to your trade, region, and insurance profile every Monday.</p>
            <label className="check-line">
              <input type="checkbox" checked={alerts.enabled} onChange={(event) => setAlerts({ ...alerts, enabled: event.target.checked })} />
              Weekly WA Tender Alerts
            </label>
            <div className="chip-row">
              {REGIONS.map((region) => (
                <button
                  key={region}
                  type="button"
                  className={`chip ${alerts.regions.includes(region) ? "on" : ""}`}
                  aria-pressed={alerts.regions.includes(region)}
                  onClick={() =>
                    setAlerts({
                      ...alerts,
                      regions: alerts.regions.includes(region)
                        ? alerts.regions.filter((item) => item !== region)
                        : [...alerts.regions, region],
                    })
                  }
                >
                  {region}
                </button>
              ))}
            </div>
            <label>
              Scope keywords
              <input value={alerts.keywords} onChange={(event) => setAlerts({ ...alerts, keywords: event.target.value })} />
            </label>
            <button className="btn btn-primary" type="button" onClick={() => void saveAlerts()}>Save alert preferences</button>
          </section>

          <section className="card">
            <h2>Delete account</h2>
            <p className="muted">This permanently deletes the account and cascades saved profile, tender, and alert data.</p>
            <button className="btn btn-secondary" type="button" onClick={() => void deleteAccount()}>Delete account</button>
          </section>
        </>
      )}
    </div>
  );
}

function RegisterBlock({
  title,
  addLabel,
  onAdd,
  children,
}: {
  title: string;
  addLabel: string;
  onAdd: () => void;
  children: ReactNode;
}) {
  return (
    <div className="register-block">
      <strong>{title}</strong>
      {children}
      <button className="btn btn-secondary" type="button" onClick={onAdd}>
        {addLabel}
      </button>
    </div>
  );
}

function ExpiryField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const status = expiryLabel(expiryStatus(value));
  return (
    <label>
      {label}
      <input type="date" value={value} onChange={(event) => onChange(event.target.value)} />
      {status ? <em className={status === "EXPIRED" ? "expiry-expired" : "expiry-soon"}>{status}</em> : null}
    </label>
  );
}
