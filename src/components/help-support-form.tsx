"use client";

import { useState } from "react";

export function HelpSupportForm() {
  const [note, setNote] = useState("");
  const [status, setStatus] = useState<string | null>(null);

  async function escalate() {
    setStatus(null);
    await fetch("/api/support-contact", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ping: true }),
    }).catch(() => undefined);
    const subject = encodeURIComponent("BidCheck AU support");
    const body = encodeURIComponent(note.trim() || "I need help with BidCheck AU.");
    window.location.href = `mailto:support@bidcheck.au?subject=${subject}&body=${body}`;
    setStatus("Opening email to support. BidCheck stores only that a support contact happened, not the message or email address.");
  }

  return (
    <form
      className="help-support"
      onSubmit={(event) => {
        event.preventDefault();
        void escalate();
      }}
    >
      <label>
        What do you need help with?
        <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={4} />
      </label>
      <button className="btn btn-primary" type="submit">
        Escalate to support
      </button>
      <p className="muted">
        This opens your email app. BidCheck does not store the message or your email address. It stores only a support-contact count and timestamp.
      </p>
      {status ? <p className="ok">{status}</p> : null}
    </form>
  );
}
