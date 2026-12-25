import { createHash, randomInt, timingSafeEqual } from "node:crypto";

export function generateLoginCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

export function hashLoginCode(code: string): string {
  return createHash("sha256").update(code.trim()).digest("hex");
}

export function loginCodeMatches(code: string, codeHash: string): boolean {
  const actual = Buffer.from(hashLoginCode(code), "hex");
  const expected = Buffer.from(codeHash, "hex");
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

export function loginCodeExpiry(now = new Date()): Date {
  return new Date(now.getTime() + 15 * 60 * 1000);
}

export function loginCodeIsUsable(expiresAt: Date, usedAt: Date | null, now = new Date()): boolean {
  return !usedAt && expiresAt.getTime() > now.getTime();
}
