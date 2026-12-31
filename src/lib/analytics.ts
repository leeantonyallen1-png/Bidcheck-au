export const TRACK_EVENT_TYPES = [
  "pageview",
  "sample_open",
  "upload_preview",
  "checkout_click",
  "account_signin",
  "anaxa_click",
  "challenge_start",
  "challenge_doc_open",
  "challenge_profile_edit",
  "challenge_run",
  "challenge_complete",
  "challenge_export",
  "challenge_to_checkout",
  "pricing_view",
  "checkout_start",
  "support_contact",
  "paid",
  "refunded",
  "subscription_cancelled",
  "paid_scan",
] as const;

export type TrackEventType = (typeof TRACK_EVENT_TYPES)[number];

export type TrackPayload = {
  eventType: TrackEventType;
  path: string;
  referrerHost?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  plan?: string;
};

const ATTRIBUTION_KEY = "bidcheck_attribution";
const CRAWLER = /bot|crawler|spider|slurp|headless|lighthouse/i;

export function isAutomatedCrawler(userAgent: string | null): boolean {
  return Boolean(userAgent && CRAWLER.test(userAgent));
}

const SERVER_ONLY_EVENTS = new Set(["paid", "refunded", "subscription_cancelled", "paid_scan", "checkout_start"]);

export function parseTrackPayload(input: unknown): TrackPayload | null {
  if (!input || typeof input !== "object") return null;
  const body = input as Record<string, unknown>;
  const eventType = typeof body.eventType === "string" ? body.eventType : "";
  if (!TRACK_EVENT_TYPES.includes(eventType as TrackEventType)) return null;
  if (SERVER_ONLY_EVENTS.has(eventType)) return null;
  const path = clampPath(body.path);
  if (!path) return null;
  return {
    eventType: eventType as TrackEventType,
    path,
    referrerHost: clampField(body.referrerHost),
    utmSource: clampField(body.utmSource),
    utmMedium: clampField(body.utmMedium),
    utmCampaign: clampField(body.utmCampaign),
    utmContent: clampField(body.utmContent),
    utmTerm: clampField(body.utmTerm),
    plan: clampField(body.plan),
  };
}

export function trackEvent(eventType: TrackEventType, options: { path?: string; plan?: string } = {}): void {
  if (typeof window === "undefined") return;
  const attribution = readAttribution();
  const payload: TrackPayload = {
    eventType,
    path: options.path || window.location.pathname || "/",
    plan: options.plan,
    ...attribution,
  };
  const body = JSON.stringify(payload);
  try {
    const blob = new Blob([body], { type: "application/json" });
    if (navigator.sendBeacon?.("/api/track", blob)) return;
  } catch {
    // Fall through to keepalive fetch.
  }
  void fetch("/api/track", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    keepalive: true,
  }).catch(() => undefined);
}

export function rememberAttribution(search: URLSearchParams, referrer: string): void {
  if (typeof window === "undefined") return;
  const existing = readAttribution();
  const next = {
    utmSource: clampField(search.get("utm_source")) || existing.utmSource,
    utmMedium: clampField(search.get("utm_medium")) || existing.utmMedium,
    utmCampaign: clampField(search.get("utm_campaign")) || existing.utmCampaign,
    utmContent: clampField(search.get("utm_content")) || existing.utmContent,
    utmTerm: clampField(search.get("utm_term")) || existing.utmTerm,
    referrerHost: referrerHost(referrer) || existing.referrerHost,
  };
  sessionStorage.setItem(ATTRIBUTION_KEY, JSON.stringify(next));
}

function readAttribution(): Partial<TrackPayload> {
  if (typeof window === "undefined") return {};
  try {
    const raw = sessionStorage.getItem(ATTRIBUTION_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      referrerHost: clampField(parsed.referrerHost),
      utmSource: clampField(parsed.utmSource),
      utmMedium: clampField(parsed.utmMedium),
      utmCampaign: clampField(parsed.utmCampaign),
      utmContent: clampField(parsed.utmContent),
      utmTerm: clampField(parsed.utmTerm),
    };
  } catch {
    return {};
  }
}

function referrerHost(referrer: string): string | undefined {
  if (!referrer) return undefined;
  try {
    const host = new URL(referrer).hostname.toLowerCase();
    if (!host || host === "bidcheck.au" || host === "www.bidcheck.au" || host === "localhost") return undefined;
    return host.slice(0, 100);
  } catch {
    return undefined;
  }
}

function clampPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const path = value.trim();
  if (!path.startsWith("/") || path.length > 200) return null;
  return path;
}

function clampField(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, 100);
}
