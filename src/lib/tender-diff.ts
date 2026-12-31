export type DiffReport = {
  verdict: string;
  score: number;
  hardBlockerOverride?: boolean;
  hardBlockers?: string[];
  missingDocuments?: { references?: string[] } | null;
  dates?: Array<{ id: string; value: string }>;
  compliance?: Array<{ id: string; requirement: string; status: string }>;
  redFlags?: Array<{ id: string; title: string }>;
};

export function tenderVersionDiff(previous: DiffReport, next: DiffReport): string {
  const lines: string[] = [];
  const prevVerdict = previous.hardBlockerOverride ? "NO-GO (Hard Blocker Override)" : previous.verdict;
  const nextVerdict = next.hardBlockerOverride ? "NO-GO (Hard Blocker Override)" : next.verdict;
  if (prevVerdict !== nextVerdict) lines.push(`Verdict changed from ${prevVerdict} to ${nextVerdict}.`);
  if (previous.score !== next.score) lines.push(`Score changed from ${previous.score}/100 to ${next.score}/100.`);

  const prevClose = previous.dates?.find((item) => item.id === "closing")?.value ?? "not extracted";
  const nextClose = next.dates?.find((item) => item.id === "closing")?.value ?? "not extracted";
  if (prevClose !== nextClose) lines.push(`Closing date changed from ${prevClose} to ${nextClose}.`);

  const prevBlockers = previous.hardBlockers ?? [];
  const nextBlockers = next.hardBlockers ?? [];
  if (prevBlockers.join("|") !== nextBlockers.join("|")) {
    lines.push(
      `Hard blockers changed from ${prevBlockers.length ? prevBlockers.join("; ") : "none"} to ${
        nextBlockers.length ? nextBlockers.join("; ") : "none"
      }.`,
    );
  }

  const prevMissing = previous.missingDocuments?.references ?? [];
  const nextMissing = next.missingDocuments?.references ?? [];
  if (prevMissing.join("|") !== nextMissing.join("|")) {
    lines.push(
      `Missing documents changed from ${prevMissing.length ? prevMissing.join(", ") : "none"} to ${
        nextMissing.length ? nextMissing.join(", ") : "none"
      }.`,
    );
  }

  const requirementDiff = listDiff(
    (previous.compliance ?? []).map((item) => `${item.requirement} (${item.status})`),
    (next.compliance ?? []).map((item) => `${item.requirement} (${item.status})`),
  );
  if (requirementDiff) lines.push(`Requirements changed: ${requirementDiff}.`);

  const commercialDiff = listDiff(
    (previous.redFlags ?? []).map((item) => item.title),
    (next.redFlags ?? []).map((item) => item.title),
  );
  if (commercialDiff) lines.push(`Commercial terms changed: ${commercialDiff}.`);

  if (prevVerdict !== nextVerdict) lines.push(`Recommendation effect: ${prevVerdict} to ${nextVerdict}.`);

  return lines.length ? lines.join(" ") : "No change in verdict, score, closing date, hard blockers, missing documents, requirements, or commercial terms.";
}

function listDiff(previous: string[], next: string[]): string {
  const added = next.filter((item) => !previous.includes(item));
  const removed = previous.filter((item) => !next.includes(item));
  const parts = [];
  if (added.length) parts.push(`added ${added.join(", ")}`);
  if (removed.length) parts.push(`removed ${removed.join(", ")}`);
  return parts.join("; ");
}
