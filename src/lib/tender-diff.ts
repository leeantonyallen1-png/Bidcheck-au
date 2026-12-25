export type DiffReport = {
  verdict: string;
  score: number;
  hardBlockerOverride?: boolean;
  hardBlockers?: string[];
  missingDocuments?: { references?: string[] } | null;
  dates?: Array<{ id: string; value: string }>;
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

  return lines.length ? lines.join(" ") : "No change in verdict, score, closing date, hard blockers, or missing documents.";
}
