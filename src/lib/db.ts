import { Pool, type QueryResult, type QueryResultRow } from "pg";

let pool: Pool | null = null;
let migrated: Promise<void> | null = null;

export function dbConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

function sslFor(url: string): { rejectUnauthorized: false } | undefined {
  if (/localhost|127\.0\.0\.1/i.test(url)) return undefined;
  return { rejectUnauthorized: false };
}

export async function getDb(): Promise<Pool | null> {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) return null;
  if (!pool) {
    pool = new Pool({
      connectionString: url,
      ssl: sslFor(url),
      max: 5,
    });
  }
  if (!migrated) migrated = migrate(pool);
  try {
    await migrated;
  } catch (error) {
    migrated = null;
    throw error;
  }
  return pool;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<QueryResult<T> | null> {
  const db = await getDb();
  if (!db) return null;
  return db.query<T>(text, params);
}

async function migrate(db: Pool): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      stripe_customer_id TEXT,
      created_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ
    );
    CREATE TABLE IF NOT EXISTS login_codes (
      id UUID PRIMARY KEY,
      email TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ
    );
    CREATE TABLE IF NOT EXISTS sessions (
      id UUID PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT UNIQUE NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ
    );
    CREATE TABLE IF NOT EXISTS company_profiles (
      user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      company_name TEXT,
      abn TEXT,
      acn TEXT,
      trade TEXT,
      wa_based BOOLEAN,
      state TEXT,
      pl_limit TEXT,
      pl_expiry DATE,
      pi_limit TEXT,
      pi_expiry DATE,
      workers_comp BOOLEAN,
      wc_expiry DATE,
      plant_limit TEXT,
      iso_9001 BOOLEAN,
      iso_45001 BOOLEAN,
      iso_14001 BOOLEAN,
      licences_notes TEXT,
      profile_json JSONB,
      updated_at TIMESTAMPTZ
    );
    CREATE TABLE IF NOT EXISTS tenders (
      id UUID PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      rft_number TEXT,
      title TEXT NOT NULL,
      issuer TEXT,
      latest_version INT NOT NULL DEFAULT 1,
      created_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ
    );
    CREATE TABLE IF NOT EXISTS tender_versions (
      id UUID PRIMARY KEY,
      tender_id UUID NOT NULL REFERENCES tenders(id) ON DELETE CASCADE,
      version_number INT NOT NULL,
      source_files_json JSONB,
      report_json JSONB NOT NULL,
      checklist_json JSONB,
      verification_json JSONB,
      diff_summary TEXT,
      created_at TIMESTAMPTZ
    );
    CREATE TABLE IF NOT EXISTS alert_preferences (
      user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      enabled BOOLEAN NOT NULL DEFAULT false,
      regions_json JSONB,
      trades_json JSONB,
      keywords TEXT,
      updated_at TIMESTAMPTZ
    );
    CREATE TABLE IF NOT EXISTS analytics_events (
      id BIGSERIAL PRIMARY KEY,
      event_type TEXT NOT NULL,
      path TEXT NOT NULL,
      referrer_host TEXT,
      utm_source TEXT,
      utm_medium TEXT,
      utm_campaign TEXT,
      utm_content TEXT,
      utm_term TEXT,
      plan TEXT,
      amount_cents INT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE analytics_events ADD COLUMN IF NOT EXISTS amount_cents INT;
    CREATE INDEX IF NOT EXISTS idx_analytics_events_created_at ON analytics_events (created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_analytics_events_type_path ON analytics_events (event_type, path);
    CREATE TABLE IF NOT EXISTS analysis_usage (
      id BIGSERIAL PRIMARY KEY,
      model TEXT NOT NULL,
      input_tokens INT NOT NULL DEFAULT 0,
      output_tokens INT NOT NULL DEFAULT 0,
      estimated_cost_usd NUMERIC(12, 6) NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS support_contact_events (
      id BIGSERIAL PRIMARY KEY,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS stripe_events (
      event_id TEXT PRIMARY KEY,
      event_type TEXT NOT NULL,
      amount_cents INT,
      currency TEXT,
      customer_id TEXT,
      subscription_status TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}
