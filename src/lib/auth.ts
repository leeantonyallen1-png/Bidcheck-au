import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { query } from "./db";
import type { SavedCompanyProfile } from "./account-profile";
import { EMPTY_COMPANY_PROFILE } from "./account-profile";

export const SESSION_COOKIE = "bidcheck_session";
const SESSION_DAYS = 30;

export type SessionUser = {
  id: string;
  email: string;
  stripeCustomerId: string | null;
};

function sessionSecret(): string {
  return process.env.STRIPE_SECRET_KEY?.trim() || process.env.DATABASE_URL?.trim() || "bidcheck-local-session";
}

export function hashToken(token: string): string {
  return createHmac("sha256", sessionSecret()).update(token).digest("hex");
}

export function sessionCookie(token: string): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 24 * 60 * 60}${secure}`;
}

export function clearSessionCookie(): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

export function readSessionToken(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;
  const token = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`))
    ?.slice(SESSION_COOKIE.length + 1);
  return token || null;
}

export async function upsertUser(email: string, stripeCustomerId?: string | null): Promise<SessionUser | null> {
  const existing = await query<{ id: string; email: string; stripe_customer_id: string | null }>(
    "SELECT id, email, stripe_customer_id FROM users WHERE email = $1",
    [email],
  );
  if (!existing) return null;
  if (existing.rows[0]) {
    if (stripeCustomerId && stripeCustomerId !== existing.rows[0].stripe_customer_id) {
      await query("UPDATE users SET stripe_customer_id = $2, updated_at = NOW() WHERE id = $1", [
        existing.rows[0].id,
        stripeCustomerId,
      ]);
    }
    return {
      id: existing.rows[0].id,
      email: existing.rows[0].email,
      stripeCustomerId: stripeCustomerId || existing.rows[0].stripe_customer_id,
    };
  }
  const id = crypto.randomUUID();
  await query(
    "INSERT INTO users (id, email, stripe_customer_id, created_at, updated_at) VALUES ($1, $2, $3, NOW(), NOW())",
    [id, email, stripeCustomerId ?? null],
  );
  return { id, email, stripeCustomerId: stripeCustomerId ?? null };
}

export async function createSession(userId: string): Promise<string | null> {
  const token = randomBytes(32).toString("base64url");
  const result = await query(
    "INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at) VALUES ($1, $2, $3, NOW() + INTERVAL '30 days', NOW())",
    [crypto.randomUUID(), userId, hashToken(token)],
  );
  return result ? token : null;
}

export async function userFromRequest(request: Request): Promise<SessionUser | null> {
  const token = readSessionToken(request.headers.get("cookie"));
  if (!token) return null;
  const result = await query<{ id: string; email: string; stripe_customer_id: string | null; expires_at: Date }>(
    `SELECT users.id, users.email, users.stripe_customer_id, sessions.expires_at
     FROM sessions JOIN users ON users.id = sessions.user_id
     WHERE sessions.token_hash = $1`,
    [hashToken(token)],
  );
  const row = result?.rows[0];
  if (!row || new Date(row.expires_at).getTime() <= Date.now()) return null;
  return { id: row.id, email: row.email, stripeCustomerId: row.stripe_customer_id };
}

export async function revokeSession(request: Request): Promise<void> {
  const token = readSessionToken(request.headers.get("cookie"));
  if (!token) return;
  await query("DELETE FROM sessions WHERE token_hash = $1", [hashToken(token)]);
}

export async function loadCompanyProfile(userId: string): Promise<SavedCompanyProfile> {
  const result = await query<{
    company_name: string | null;
    abn: string | null;
    acn: string | null;
    trade: string | null;
    wa_based: boolean | null;
    state: string | null;
    pl_limit: string | null;
    pl_expiry: string | null;
    pi_limit: string | null;
    pi_expiry: string | null;
    workers_comp: boolean | null;
    wc_expiry: string | null;
    plant_limit: string | null;
    iso_9001: boolean | null;
    iso_45001: boolean | null;
    iso_14001: boolean | null;
    licences_notes: string | null;
    profile_json: Partial<SavedCompanyProfile> | null;
  }>(
    `SELECT company_name, abn, acn, trade, wa_based, state, pl_limit, pl_expiry::text, pi_limit, pi_expiry::text,
            workers_comp, wc_expiry::text, plant_limit, iso_9001, iso_45001, iso_14001, licences_notes, profile_json
     FROM company_profiles WHERE user_id = $1`,
    [userId],
  );
  const row = result?.rows[0];
  if (!row) return { ...EMPTY_COMPANY_PROFILE };
  return {
    companyName: row.company_name ?? "",
    abn: row.abn ?? "",
    acn: row.acn ?? "",
    trade: (row.trade as SavedCompanyProfile["trade"]) || "civil",
    waBased: row.wa_based ?? true,
    state: row.state ?? "WA",
    plLimit: (row.pl_limit as SavedCompanyProfile["plLimit"]) || "20m",
    plExpiry: row.pl_expiry ?? "",
    piLimit: (row.pi_limit as SavedCompanyProfile["piLimit"]) || "none",
    piExpiry: row.pi_expiry ?? "",
    workersComp: row.workers_comp ?? true,
    wcExpiry: row.wc_expiry ?? "",
    plantLimit: row.plant_limit ?? "",
    iso9001: Boolean(row.iso_9001),
    iso45001: Boolean(row.iso_45001),
    iso14001: Boolean(row.iso_14001),
    licencesNotes: row.licences_notes ?? "",
    licences: Array.isArray(row.profile_json?.licences) ? row.profile_json.licences : [],
    insurances: Array.isArray(row.profile_json?.insurances) ? row.profile_json.insurances : [],
    prequalificationRows: Array.isArray(row.profile_json?.prequalificationRows)
      ? row.profile_json.prequalificationRows
      : row.profile_json?.prequalifications
        ? [{ name: row.profile_json.prequalifications, reference: "", expiry: "" }]
        : [],
    prequalifications: row.profile_json?.prequalifications ?? "",
    certifications: row.profile_json?.certifications ?? "",
    standardExclusions: row.profile_json?.standardExclusions ?? "",
    capacity: row.profile_json?.capacity ?? "",
    experience: row.profile_json?.experience ?? "",
  };
}

export function tokensMatch(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
