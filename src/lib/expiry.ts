export type ExpiryStatus = "ok" | "expiring" | "expired" | "unknown";

export function expiryStatus(expiry: string | null | undefined, now = new Date()): ExpiryStatus {
  if (!expiry) return "unknown";
  const match = expiry.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return "unknown";
  const end = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((end.getTime() - today.getTime()) / 86_400_000);
  if (days < 0) return "expired";
  if (days <= 30) return "expiring";
  return "ok";
}

export function expiryLabel(status: ExpiryStatus): string | null {
  if (status === "expired") return "EXPIRED";
  if (status === "expiring") return "EXPIRING SOON";
  return null;
}
