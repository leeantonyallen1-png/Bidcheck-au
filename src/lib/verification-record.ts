import type { VerificationRecord } from "./types";

function key(reportId: string): string {
  return `bidcheck-verification:${reportId}`;
}

export function loadVerificationRecord(reportId: string): VerificationRecord {
  if (typeof window === "undefined") return { reviewer: "", verifiedOn: "", notes: "" };
  try {
    const raw = localStorage.getItem(key(reportId));
    if (!raw) return { reviewer: "", verifiedOn: "", notes: "" };
    const parsed = JSON.parse(raw) as Partial<VerificationRecord>;
    return {
      reviewer: typeof parsed.reviewer === "string" ? parsed.reviewer : "",
      verifiedOn: typeof parsed.verifiedOn === "string" ? parsed.verifiedOn : "",
      notes: typeof parsed.notes === "string" ? parsed.notes : "",
    };
  } catch {
    return { reviewer: "", verifiedOn: "", notes: "" };
  }
}

export function saveVerificationRecord(reportId: string, record: VerificationRecord): void {
  localStorage.setItem(key(reportId), JSON.stringify(record));
}
