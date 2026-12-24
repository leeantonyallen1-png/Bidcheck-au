type Bucket = { hits: number[] };

const buckets = new Map<string, Bucket>();

export function clientKey(request: Request): string {
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 80);
  const forwarded = request.headers.get("x-forwarded-for");
  const hops = forwarded?.split(",").map((part) => part.trim()).filter(Boolean) ?? [];
  const ip = hops.at(-1) || "local";
  return ip.slice(0, 80);
}

export function allowGlobal(key: string, limit: number, windowMs: number): boolean {
  return allowRequest(`global:${key}`, limit, windowMs);
}

export function allowRequest(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const bucket = buckets.get(key) ?? { hits: [] };
  bucket.hits = bucket.hits.filter((time) => now - time < windowMs);
  if (bucket.hits.length >= limit) {
    buckets.set(key, bucket);
    return false;
  }
  bucket.hits.push(now);
  buckets.set(key, bucket);
  if (buckets.size > 4000) {
    const oldest = buckets.keys().next().value;
    if (oldest) buckets.delete(oldest);
  }
  return true;
}

export function assertSameOrigin(request: Request): void {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    throw new Error("Cross-site request blocked.");
  }
}
