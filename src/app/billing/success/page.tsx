"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { clearPendingPack, loadPendingPack } from "@/lib/pending-pack";
import { persistReport } from "@/lib/profile-storage";

function SuccessInner() {
  const params = useSearchParams();
  const router = useRouter();
  const [message, setMessage] = useState("Confirming payment…");
  const [analysing, setAnalysing] = useState(false);
  const [step, setStep] = useState(0);
  const [needsReupload, setNeedsReupload] = useState(false);
  const [confirmation, setConfirmation] = useState<{
    checkoutSessionId: string;
    paymentIntentId: string | null;
    receiptNumber: string | null;
  } | null>(null);

  useEffect(() => {
    const sessionId = params.get("session_id");
    if (!sessionId) {
      setMessage("No checkout session was returned.");
      return;
    }
    fetch(`/api/billing/confirm?session_id=${encodeURIComponent(sessionId)}`)
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Payment could not be confirmed.");
        setConfirmation(data.confirmation ?? { checkoutSessionId: sessionId, paymentIntentId: null, receiptNumber: null });
        setMessage(
          data.plan === "monthly"
            ? "Monthly plan is active. Unlocking your uploaded tender pack…"
            : data.credits === 0
              ? "This single-tender payment has already been used. Buy another tender to run a new analysis."
              : "Payment confirmed. Unlocking your uploaded tender pack…",
        );
        if (data.credits === 0 && data.plan !== "monthly") return;
        return unlockPendingPack();
      })
      .catch((error: unknown) => {
        setMessage(error instanceof Error ? error.message : "Payment could not be confirmed.");
      });

    async function unlockPendingPack() {
      try {
        const pending = await loadPendingPack();
        setAnalysing(true);
        setStep(0);
        if (!pending) {
          setNeedsReupload(true);
          setMessage("Payment is confirmed. Upload your tender pack to open the full report.");
          return;
        }
        const form = new FormData();
        pending.files.forEach((file) => form.append("files", file));
        form.set("profile", JSON.stringify(pending.profile));
        const response = await fetch("/api/analyse", { method: "POST", body: form });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "The paid analysis could not be re-run.");
        setAnalysing(false);
        persistReport(payload.report);
        await clearPendingPack();
        router.push("/report");
      } catch (error) {
        setNeedsReupload(true);
        setMessage(error instanceof Error ? error.message : "The paid analysis could not be re-run. Re-upload the pack.");
      }
    }
  }, [params, router]);

  useEffect(() => {
    if (!analysing) return;
    const timers = [
      window.setTimeout(() => setStep(1), 8000),
      window.setTimeout(() => setStep(2), 25000),
      window.setTimeout(() => setStep(3), 50000),
    ];
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [analysing]);

  return (
    <div className="wrap report">
      <div className="card">
        <h2>Welcome to BidCheck AU</h2>
        <p>{message}</p>
        {analysing ? (
          <div className="loading" role="status">
            <p>This usually takes about 1–2 minutes.</p>
            <ol className="load-steps">
              {["Reading documents", "Extracting requirements", "Checking dates and addenda", "Building the report"].map((label, index) => (
                <li key={label} className={index === step ? "on" : index < step ? "done" : ""}>
                  {index + 1}. {label}
                </li>
              ))}
            </ol>
          </div>
        ) : null}
        <ol>
          <li>Open the full report and check every citation against the PDF.</li>
          <li>Save the company profile so the next scan starts from your licences and insurance.</li>
          <li>Save the tender, then upload the pack again with any later addendum to compare versions.</li>
        </ol>
        {confirmation ? (
          <div className="ok">
            <p>
              <strong>Payment confirmation</strong>
            </p>
            <p>Checkout session: {confirmation.checkoutSessionId}</p>
            {confirmation.paymentIntentId ? <p>Payment intent: {confirmation.paymentIntentId}</p> : null}
            {confirmation.receiptNumber ? <p>Receipt number: {confirmation.receiptNumber}</p> : null}
            <p>Keep this reference if you restore access on another device. Use it with the checkout email.</p>
          </div>
        ) : null}
        <Link className="btn btn-primary" href="/">
          {needsReupload ? "Upload your tender pack" : "Return to BidCheck AU"}
        </Link>
      </div>
    </div>
  );
}

export default function BillingSuccessPage() {
  return (
    <div className="site-shell">
      <SiteHeader />
      <Suspense fallback={<div className="wrap report">Confirming payment…</div>}>
        <SuccessInner />
      </Suspense>
      <SiteFooter />
    </div>
  );
}
