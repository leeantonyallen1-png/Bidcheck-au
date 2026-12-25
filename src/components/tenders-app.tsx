"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { persistReport } from "@/lib/profile-storage";
import type { AnalysisReport } from "@/lib/types";

type TenderRow = {
  id: string;
  rftNumber: string | null;
  title: string;
  issuer: string | null;
  latestVersion: number;
  verdict: string;
  score: number;
  closing: string | null;
  openReturnables: number;
};

export function TendersApp() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [tenders, setTenders] = useState<TenderRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function load() {
    const me = await fetch("/api/auth/me").then((response) => response.json());
    if (!me.signedIn) {
      setSignedIn(false);
      return;
    }
    setSignedIn(true);
    const response = await fetch("/api/tenders");
    const data = await response.json();
    if (!response.ok) setError(data.error || "Could not load saved tenders.");
    else setTenders(data.tenders ?? []);
  }

  useEffect(() => {
    void load();
  }, []);

  async function openReport(id: string) {
    const response = await fetch(`/api/tenders/${id}`);
    const data = await response.json();
    if (!response.ok) {
      setError(data.error || "Could not open that tender.");
      return;
    }
    persistReport(data.report as AnalysisReport);
    window.location.href = `/report?tenderId=${encodeURIComponent(id)}`;
  }

  async function reassess(id: string, files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    const form = new FormData();
    [...files].forEach((file) => form.append("files", file));
    const analysed = await fetch("/api/analyse", { method: "POST", body: form });
    const analysis = await analysed.json();
    if (!analysed.ok) {
      setError(analysis.error || "Re-assessment failed.");
      return;
    }
    const saved = await fetch("/api/tenders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tenderId: id,
        report: analysis.report,
        sourceFiles: [...files].map((file) => file.name),
      }),
    });
    const data = await saved.json();
    if (!saved.ok) setError(data.error || "Could not save the new version.");
    else {
      setMessage(data.diff || `Saved version ${data.version}.`);
      await load();
    }
  }

  async function remove(id: string) {
    if (!window.confirm("Delete this saved tender and all of its versions?")) return;
    const response = await fetch(`/api/tenders/${id}`, { method: "DELETE" });
    if (!response.ok) setError("Could not delete that tender.");
    else await load();
  }

  return (
    <div className="wrap account-page">
      <p className="eyebrow">BidCheck AU</p>
      <h1>My Tenders</h1>
      <p className="muted">
        Raw RFT PDFs are processed in memory and never stored. Only your structured tender briefs and checklist progress are saved here until you delete them.
      </p>
      <p className="muted">
        Weekly WA Tender Alerts are included with A$99/mo Unlimited. Set regions and trade focus on <Link href="/account">Account</Link>.
      </p>
      {message ? <div className="ok">{message}</div> : null}
      {error ? <div className="alert">{error}</div> : null}
      {signedIn === false ? (
        <section className="card">
          <h2>Sign in to see saved tenders</h2>
          <Link className="btn btn-primary" href="/account">Account</Link>
        </section>
      ) : null}
      {signedIn && !tenders.length ? <p className="muted">No saved tenders yet. Analyse an RFT and choose Save to My Tenders.</p> : null}
      <div className="tender-list">
        {tenders.map((tender) => (
          <article className="card" key={tender.id}>
            <p className="eyebrow">{tender.rftNumber || "RFT"} · v{tender.latestVersion}</p>
            <h2>{tender.title}</h2>
            <p className="muted">{tender.issuer || "Issuer not extracted"}</p>
            <p>
              <span className={`badge ${tender.verdict}`}>{tender.verdict}</span> {tender.score}/100
            </p>
            <p className="muted">{tender.closing || "Closing date not extracted"}</p>
            <p className="muted">{tender.openReturnables} open returnable{tender.openReturnables === 1 ? "" : "s"}</p>
            <div className="guide-actions">
              <button className="btn btn-primary" type="button" onClick={() => void openReport(tender.id)}>Open Report</button>
              <label className="btn btn-secondary">
                Upload Addendum / Re-assess
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  multiple
                  hidden
                  onChange={(event) => void reassess(tender.id, event.target.files)}
                />
              </label>
              <button className="btn btn-line" type="button" onClick={() => void remove(tender.id)}>Delete Tender</button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
