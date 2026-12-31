"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { persistReport } from "@/lib/profile-storage";
import type { AnalysisReport } from "@/lib/types";
import { actionProgress, seedActions, type TrackedAction } from "@/lib/action-tracking";
import { buildDecisionBrief } from "@/lib/decision-brief";

type TenderRow = {
  id: string;
  rftNumber: string | null;
  title: string;
  issuer: string | null;
  latestVersion: number;
  verdict: string;
  score: number;
  preview?: boolean;
  closing: string | null;
  openReturnables: number;
};

export function TendersApp() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [tenders, setTenders] = useState<TenderRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [actions, setActions] = useState<Record<string, TrackedAction[]>>({});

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
        To compare an addendum, upload the earlier pack together with the new addendum. BidCheck does not keep the PDFs, so the comparison uses the newly uploaded files and the previously saved brief.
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
              {tender.preview ? "Preliminary preview - full report not yet unlocked" : <><span className={`badge ${tender.verdict}`}>{tender.verdict}</span> {tender.score}/100</>}
            </p>
            <p className="muted">{tender.closing || "Closing date not extracted"}</p>
            <p className="muted">{tender.openReturnables} open returnable{tender.openReturnables === 1 ? "" : "s"}</p>
            <p className="muted">Verified from uploaded documents where a citation exists. Portal notices and addenda not uploaded require a manual portal check.</p>
            <ActionPanel
              tenderId={tender.id}
              actions={actions[tender.id] ?? []}
              onLoad={() => void loadActions(tender.id)}
              onChange={(next) => setActions((current) => ({ ...current, [tender.id]: next }))}
            />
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

  async function loadActions(id: string) {
    const response = await fetch(`/api/tenders/${id}`);
    const data = await response.json();
    if (!response.ok) {
      setError(data.error || "Could not load actions.");
      return;
    }
    const report = data.report as AnalysisReport;
    const brief = buildDecisionBrief(report);
    const saved = (data.checklist?.actions ?? {}) as Record<string, Partial<TrackedAction>>;
    setActions((current) => ({
      ...current,
      [id]: seedActions(
        [...brief.mandatory, ...brief.missing, ...brief.preAward].map((item) => ({ id: item.id, title: item.title })),
        saved,
      ),
    }));
  }
}

function ActionPanel({
  tenderId,
  actions,
  onLoad,
  onChange,
}: {
  tenderId: string;
  actions: TrackedAction[];
  onLoad: () => void;
  onChange: (actions: TrackedAction[]) => void;
}) {
  const progress = actionProgress(actions);
  async function save(next: TrackedAction[]) {
    onChange(next);
    const payload = Object.fromEntries(next.map((item) => [item.id, { owner: item.owner, status: item.status, note: item.note }]));
    await fetch(`/api/tenders/${tenderId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ checklist: { actions: payload } }),
    });
  }
  if (!actions.length) {
    return (
      <button className="btn btn-line" type="button" onClick={onLoad}>
        Track actions
      </button>
    );
  }
  return (
    <div className="action-track">
      <p>{progress.label}</p>
      <progress max={progress.total || 1} value={progress.done} />
      {actions.map((action) => (
        <div key={action.id} className="action-row">
          <strong>{action.title}</strong>
          <input
            aria-label={`Owner for ${action.title}`}
            placeholder="Owner name or role"
            value={action.owner}
            onChange={(event) => onChange(actions.map((item) => (item.id === action.id ? { ...item, owner: event.target.value } : item)))}
            onBlur={() => void save(actions)}
          />
          <select
            aria-label={`Status for ${action.title}`}
            value={action.status}
            onChange={(event) => {
              const next = actions.map((item) =>
                item.id === action.id ? { ...item, status: event.target.value as TrackedAction["status"] } : item,
              );
              void save(next);
            }}
          >
            <option value="open">Open</option>
            <option value="in_progress">In progress</option>
            <option value="resolved">Resolved</option>
            <option value="not_applicable">Not applicable</option>
          </select>
          <input
            aria-label={`Note for ${action.title}`}
            placeholder="Note"
            value={action.note}
            onChange={(event) => onChange(actions.map((item) => (item.id === action.id ? { ...item, note: event.target.value } : item)))}
            onBlur={() => void save(actions)}
          />
        </div>
      ))}
    </div>
  );
}
