import { createHmac, timingSafeEqual } from "node:crypto";
import Stripe from "stripe";

export type PlanId = "single" | "monthly";

export type Entitlement = {
  plan: PlanId;
  credits: number | null;
  exp: number;
  sid: string;
  customerId?: string;
  email?: string;
  scanned?: boolean;
};

const COOKIE = "bidcheck_entitlement";

export function stripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY?.trim());
}

export function getStripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) return null;
  return new Stripe(key);
}

export function billingMode(): "demo" | "live" {
  return stripeConfigured() ? "live" : "demo";
}

export function cookieName(): string {
  return COOKIE;
}

export function signEntitlement(entitlement: Entitlement): string {
  const payload = Buffer.from(JSON.stringify(entitlement), "utf8").toString("base64url");
  const sig = hmac(payload);
  return `${payload}.${sig}`;
}

export function readEntitlement(cookieHeader: string | null): Entitlement | null {
  if (!cookieHeader) return null;
  const token = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1);
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = hmac(payload);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Entitlement;
    if (!parsed.exp || parsed.exp < Date.now()) return null;
    if (parsed.plan !== "single" && parsed.plan !== "monthly") return null;
    return parsed;
  } catch {
    return null;
  }
}

export function entitlementCookie(entitlement: Entitlement): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${COOKIE}=${signEntitlement(entitlement)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.max(
    60,
    Math.floor((entitlement.exp - Date.now()) / 1000),
  )}${secure}`;
}

export function canAnalyseUpload(entitlement: Entitlement | null): boolean {
  if (billingMode() === "demo") return true;
  if (!entitlement) return false;
  if (entitlement.plan === "monthly") return entitlement.exp > Date.now();
  return (entitlement.credits ?? 0) > 0;
}

const consumeLocks = new Set<string>();

export async function verifyLiveEntitlement(entitlement: Entitlement | null): Promise<Entitlement | null> {
  if (billingMode() === "demo") return entitlement;
  if (!entitlement) return null;
  const stripe = getStripe();
  if (!stripe) return null;

  try {
    if (entitlement.plan === "monthly") {
      const active = await monthlyStillActive(stripe, entitlement);
      return active ? { ...entitlement, credits: null } : null;
    }
    if (!entitlement.sid.startsWith("cs_")) return null;
    const session = await stripe.checkout.sessions.retrieve(entitlement.sid);
    if (session.mode !== "payment") return null;
    if (session.payment_status !== "paid" && session.status !== "complete") return null;
    const consumed = session.metadata?.bidcheck_consumed === "1";
    return {
      ...entitlement,
      credits: consumed ? 0 : 1,
      customerId:
        entitlement.customerId ||
        (typeof session.customer === "string" ? session.customer : session.customer?.id),
    };
  } catch (error) {
    console.error("BidCheck entitlement verification failed", error instanceof Error ? error.message : "unknown error");
    return null;
  }
}

export async function markSingleTenderConsumed(entitlement: Entitlement): Promise<void> {
  if (entitlement.plan !== "single" || !entitlement.sid.startsWith("cs_")) return;
  const stripe = getStripe();
  if (!stripe) return;
  const session = await stripe.checkout.sessions.retrieve(entitlement.sid);
  await stripe.checkout.sessions.update(entitlement.sid, {
    metadata: {
      ...(session.metadata ?? {}),
      plan: session.metadata?.plan || "single",
      bidcheck_consumed: "1",
    },
  });
}

export function beginSingleConsume(sessionId: string): boolean {
  if (consumeLocks.has(sessionId)) return false;
  consumeLocks.add(sessionId);
  return true;
}

export function endSingleConsume(sessionId: string): void {
  consumeLocks.delete(sessionId);
}

async function monthlyStillActive(stripe: Stripe, entitlement: Entitlement): Promise<boolean> {
  if (entitlement.sid.startsWith("sub_")) {
    const subscription = await stripe.subscriptions.retrieve(entitlement.sid);
    return subscription.status === "active" || subscription.status === "trialing";
  }
  if (entitlement.customerId) {
    const subscriptions = await stripe.subscriptions.list({
      customer: entitlement.customerId,
      status: "active",
      limit: 3,
    });
    if (subscriptions.data.length > 0) return true;
  }
  if (entitlement.sid.startsWith("cs_")) {
    const session = await stripe.checkout.sessions.retrieve(entitlement.sid);
    const subscriptionId = typeof session.subscription === "string" ? session.subscription : session.subscription?.id;
    if (!subscriptionId) return false;
    const subscription = await stripe.subscriptions.retrieve(subscriptionId);
    return subscription.status === "active" || subscription.status === "trialing";
  }
  return false;
}

export function consumeCredit(entitlement: Entitlement): Entitlement {
  if (entitlement.plan === "monthly") return entitlement;
  return { ...entitlement, credits: Math.max(0, (entitlement.credits ?? 1) - 1) };
}

export function appOrigin(request: Request): string {
  const origin = request.headers.get("origin");
  if (origin && /^https?:\/\/[A-Za-z0-9.-]+(?::\d+)?$/.test(origin)) return origin;
  return new URL(request.url).origin;
}

export function normalizeEmail(value: string): string | null {
  const email = value.trim().toLowerCase();
  if (email.length < 5 || email.length > 200) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

export function normalizePaymentConfirmation(value: string): string | null {
  const confirmation = value.trim();
  if (/^cs_[A-Za-z0-9_]+$/.test(confirmation)) return confirmation;
  if (/^pi_[A-Za-z0-9_]+$/.test(confirmation)) return confirmation;
  if (/^[A-Za-z0-9-]{4,40}$/.test(confirmation)) return confirmation;
  return null;
}

export async function entitlementForPaymentProof(
  email: string,
  confirmation: string,
): Promise<Entitlement | null> {
  const stripe = getStripe();
  if (!stripe) return null;
  const session = await checkoutSessionForConfirmation(stripe, confirmation);
  if (!session) return null;
  if (session.payment_status !== "paid" && session.status !== "complete") return null;
  if (!(await sessionBelongsToEmail(stripe, session, email))) return null;

  const plan: PlanId = session.metadata?.plan === "monthly" || session.mode === "subscription" ? "monthly" : "single";
  const customerId = typeof session.customer === "string" ? session.customer : session.customer?.id;
  const draft: Entitlement = {
    plan,
    credits: plan === "single" ? 1 : null,
    exp: Date.now() + (plan === "monthly" ? 32 : 14) * 24 * 60 * 60 * 1000,
    sid: session.id,
    customerId,
    email,
  };
  return verifyLiveEntitlement(draft);
}

export async function paymentConfirmationDetails(sessionId: string): Promise<{
  checkoutSessionId: string;
  paymentIntentId: string | null;
  receiptNumber: string | null;
}> {
  const stripe = getStripe();
  if (!stripe) {
    return { checkoutSessionId: sessionId, paymentIntentId: null, receiptNumber: null };
  }
  const session = await stripe.checkout.sessions.retrieve(sessionId, {
    expand: ["payment_intent.latest_charge"],
  });
  const paymentIntent = session.payment_intent;
  const paymentIntentId = typeof paymentIntent === "string" ? paymentIntent : paymentIntent?.id ?? null;
  let receiptNumber: string | null = null;
  if (paymentIntent && typeof paymentIntent !== "string") {
    const charge = paymentIntent.latest_charge;
    if (charge && typeof charge !== "string") receiptNumber = charge.receipt_number ?? null;
  }
  return { checkoutSessionId: session.id, paymentIntentId, receiptNumber };
}

async function checkoutSessionForConfirmation(
  stripe: Stripe,
  confirmation: string,
): Promise<Stripe.Checkout.Session | null> {
  if (confirmation.startsWith("cs_")) {
    try {
      return await stripe.checkout.sessions.retrieve(confirmation);
    } catch {
      return null;
    }
  }

  const paymentIntentId = confirmation.startsWith("pi_")
    ? confirmation
    : await paymentIntentIdForReceipt(stripe, confirmation);
  if (!paymentIntentId) return null;
  const sessions = await stripe.checkout.sessions.list({ payment_intent: paymentIntentId, limit: 1 });
  return sessions.data[0] ?? null;
}

async function paymentIntentIdForReceipt(stripe: Stripe, receiptNumber: string): Promise<string | null> {
  try {
    const charges = await stripe.charges.search({
      query: `receipt_number:"${receiptNumber}"`,
      limit: 1,
    });
    const charge = charges.data[0];
    if (!charge) return null;
    return typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id ?? null;
  } catch (error) {
    console.error("BidCheck receipt lookup failed", error instanceof Error ? error.message : "unknown error");
    return null;
  }
}

async function sessionBelongsToEmail(
  stripe: Stripe,
  session: Stripe.Checkout.Session,
  email: string,
): Promise<boolean> {
  const candidates = [session.customer_details?.email, session.customer_email];
  const customerId = typeof session.customer === "string" ? session.customer : session.customer?.id;
  if (customerId) {
    const customer = await stripe.customers.retrieve(customerId);
    if (!("deleted" in customer && customer.deleted)) candidates.push(customer.email);
  }
  return candidates.some((candidate) => normalizeEmail(candidate ?? "") === email);
}

function hmac(payload: string): string {
  const secret = process.env.STRIPE_SECRET_KEY?.trim() || "bidcheck-demo-unsigned";
  return createHmac("sha256", `bidcheck:${secret}`).update(payload).digest("base64url");
}
