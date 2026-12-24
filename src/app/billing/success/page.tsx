"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";

function SuccessInner() {
  const params = useSearchParams();
  const [message, setMessage] = useState("Confirming payment…");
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
            ? "Monthly plan is active. You can analyse uploaded tenders."
            : data.credits === 0
              ? "This single-tender payment has already been used. Buy another tender to run a new analysis."
              : "Single-tender credit is ready. Upload your RFT to run the analysis.",
        );
      })
      .catch((error: unknown) => {
        setMessage(error instanceof Error ? error.message : "Payment could not be confirmed.");
      });
  }, [params]);

  return (
    <div className="wrap report">
      <div className="card">
        <h2>Billing</h2>
        <p>{message}</p>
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
          Return to BidCheck AU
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
