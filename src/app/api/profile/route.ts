import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { loadCompanyProfile, userFromRequest } from "@/lib/auth";
import { EMPTY_COMPANY_PROFILE, type SavedCompanyProfile } from "@/lib/account-profile";
import { assertSameOrigin } from "@/lib/rate-limit";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const user = await userFromRequest(request);
  if (!user) return NextResponse.json({ error: "Sign in to load the company profile." }, { status: 401 });
  return NextResponse.json({ profile: await loadCompanyProfile(user.id) });
}

export async function PUT(request: Request) {
  try {
    assertSameOrigin(request);
  } catch {
    return NextResponse.json({ error: "Cross-site request blocked." }, { status: 403 });
  }
  const user = await userFromRequest(request);
  if (!user) return NextResponse.json({ error: "Sign in to save the company profile." }, { status: 401 });
  const body = (await request.json().catch(() => null)) as Partial<SavedCompanyProfile> | null;
  const profile = sanitizeCompanyProfile(body);
  await query(
    `INSERT INTO company_profiles (
      user_id, company_name, abn, acn, trade, wa_based, state, pl_limit, pl_expiry, pi_limit, pi_expiry,
      workers_comp, wc_expiry, plant_limit, iso_9001, iso_45001, iso_14001, licences_notes, profile_json, updated_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,NOW())
    ON CONFLICT (user_id) DO UPDATE SET
      company_name = EXCLUDED.company_name, abn = EXCLUDED.abn, acn = EXCLUDED.acn, trade = EXCLUDED.trade,
      wa_based = EXCLUDED.wa_based, state = EXCLUDED.state, pl_limit = EXCLUDED.pl_limit, pl_expiry = EXCLUDED.pl_expiry,
      pi_limit = EXCLUDED.pi_limit, pi_expiry = EXCLUDED.pi_expiry, workers_comp = EXCLUDED.workers_comp,
      wc_expiry = EXCLUDED.wc_expiry, plant_limit = EXCLUDED.plant_limit, iso_9001 = EXCLUDED.iso_9001,
      iso_45001 = EXCLUDED.iso_45001, iso_14001 = EXCLUDED.iso_14001, licences_notes = EXCLUDED.licences_notes,
      profile_json = EXCLUDED.profile_json, updated_at = NOW()`,
    [
      user.id,
      profile.companyName,
      profile.abn,
      profile.acn,
      profile.trade,
      profile.waBased,
      profile.state,
      profile.plLimit,
      profile.plExpiry || null,
      profile.piLimit,
      profile.piExpiry || null,
      profile.workersComp,
      profile.wcExpiry || null,
      profile.plantLimit,
      profile.iso9001,
      profile.iso45001,
      profile.iso14001,
      profile.licencesNotes,
      JSON.stringify(profile),
    ],
  );
  return NextResponse.json({ ok: true, profile });
}

function sanitizeCompanyProfile(input: Partial<SavedCompanyProfile> | null): SavedCompanyProfile {
  const next = { ...EMPTY_COMPANY_PROFILE, ...(input ?? {}) };
  const trades = new Set(["civil", "electrical", "earthmoving", "plumbing", "building", "engineering", "other"]);
  const pl = new Set(["none", "10m", "20m", "50m"]);
  const pi = new Set(["none", "2m", "5m", "10m"]);
  return {
    companyName: String(next.companyName ?? "").slice(0, 160),
    abn: String(next.abn ?? "").slice(0, 20),
    acn: String(next.acn ?? "").slice(0, 20),
    trade: trades.has(next.trade) ? next.trade : "civil",
    waBased: Boolean(next.waBased),
    state: String(next.state ?? "WA").slice(0, 40),
    plLimit: pl.has(next.plLimit) ? next.plLimit : "none",
    plExpiry: dateOrEmpty(next.plExpiry),
    piLimit: pi.has(next.piLimit) ? next.piLimit : "none",
    piExpiry: dateOrEmpty(next.piExpiry),
    workersComp: Boolean(next.workersComp),
    wcExpiry: dateOrEmpty(next.wcExpiry),
    plantLimit: String(next.plantLimit ?? "").slice(0, 200),
    iso9001: Boolean(next.iso9001),
    iso45001: Boolean(next.iso45001),
    iso14001: Boolean(next.iso14001),
    licencesNotes: String(next.licencesNotes ?? "").slice(0, 500),
    licences: Array.isArray(next.licences)
      ? next.licences.slice(0, 20).map((item) => ({
          kind: String(item?.kind ?? "").slice(0, 80),
          number: String(item?.number ?? "").slice(0, 40),
          expiry: dateOrEmpty(item?.expiry),
        }))
      : [],
    insurances: Array.isArray(next.insurances)
      ? next.insurances.slice(0, 20).map((item) => ({
          kind: String(item?.kind ?? "").slice(0, 80),
          limit: String(item?.limit ?? "").slice(0, 40),
          expiry: dateOrEmpty(item?.expiry),
        }))
      : [],
    prequalificationRows: Array.isArray(next.prequalificationRows)
      ? next.prequalificationRows.slice(0, 20).map((item) => ({
          name: String(item?.name ?? "").slice(0, 80),
          reference: String(item?.reference ?? "").slice(0, 80),
          expiry: dateOrEmpty(item?.expiry),
        }))
      : [],
    prequalifications: String(next.prequalifications ?? "").slice(0, 400),
    certifications: String(next.certifications ?? "").slice(0, 400),
    standardExclusions: String(next.standardExclusions ?? "").slice(0, 400),
    capacity: String(next.capacity ?? "").slice(0, 200),
    experience: String(next.experience ?? "").slice(0, 400),
  };
}

function dateOrEmpty(value: string | undefined): string {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "";
}
