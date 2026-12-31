import type { AnalysisReport, Citation, Verdict } from "./types";

export type DecisionItem = {
  id: string;
  title: string;
  detail: string;
  status?: string;
  citation: Citation | null;
  evidence: "verified" | "manual";
};

export type DecisionBrief = {
  verdict: Verdict;
  reasons: DecisionItem[];
  mandatory: DecisionItem[];
  preAward: DecisionItem[];
  postAward: DecisionItem[];
  missing: DecisionItem[];
  unconfirmed: DecisionItem[];
  commercial: DecisionItem[];
  evaluation: DecisionItem[];
  confidence: {
    notRead: string[];
    portalChecks: string[];
    ocr: string;
    assumptions: string[];
  };
};

export function buildDecisionBrief(report: AnalysisReport): DecisionBrief {
  const mandatory = report.compliance
    .filter((item) => item.findingClass === "hard_blocker")
    .map((item) => toItem(item.id, item.requirement, item.detail, item.attendanceReported ? "Reported complete pending confirmation" : item.status, item.citation, item.citation ? (item.id === "portal" ? "manual" : "verified") : "manual"));
  const preAward = report.compliance
    .filter((item) => item.findingClass === "pre_award")
    .map((item) => toItem(item.id, item.requirement, item.detail, item.attendanceReported ? "Reported complete pending confirmation" : item.status, item.citation, "verified"));
  const postAward = report.compliance
    .filter((item) => item.findingClass === "post_award")
    .map((item) => toItem(item.id, item.requirement, item.detail, item.status, item.citation, item.citation ? "verified" : "manual"));
  const missing: DecisionItem[] = [];
  const missingItems = report.compliance.filter((item) => item.findingClass === "missing_information");
  const unconfirmed = report.compliance.filter((item) => item.findingClass === "unconfirmed_information");
  if (missingItems.length) {
    for (const item of missingItems) {
      missing.push(toItem(item.id, item.requirement, item.detail, item.status, item.citation, "manual"));
    }
  } else if (report.missingDocuments) {
    missing.push(
      toItem(
        "missing-docs",
        report.missingDocuments.title,
        `${report.missingDocuments.detail} ${report.missingDocuments.references.join(", ")}`,
        "check",
        null,
        "manual",
      ),
    );
  }
  for (const page of report.unreadPages ?? []) {
    if (!missing.some((item) => item.title === page || item.detail.includes(page))) {
      missing.push(toItem(`unread-${page}`, page, `${page}. Review this page manually.`, "check", null, "manual"));
    }
  }
  for (const date of report.dates) {
    if (!date.citation || /not clearly extracted|not extracted/i.test(date.value)) {
      missing.push(toItem(`unknown-${date.id}`, date.label, date.value, "check", date.citation, "manual"));
    }
  }
  if (report.incompletePack || report.missingDocuments) {
    missing.push(
      toItem(
        "portal-addenda",
        "Portal notices and addenda not uploaded",
        "Requires manual portal check. BidCheck can only assess the documents that were uploaded.",
        "check",
        null,
        "manual",
      ),
    );
  }
  const commercial = report.redFlags.map((flag) =>
    toItem(flag.id, flag.title, flag.detail, flag.severity, flag.citation, flag.citation ? "verified" : "manual"),
  );
  const evaluation = (report.evaluationCriteria ?? []).map((item) =>
    toItem(
      item.id,
      item.criterion,
      `${item.weighting}${item.supersededBy ? ` · weighting updated by ${item.supersededBy}` : ""}`,
      "Information",
      item.citation,
      "verified",
    ),
  );

  const reasons: DecisionItem[] = report.reasons.slice(0, 8).map((reason, index) => {
    const citation =
      report.compliance.find((item) => reason.includes(item.requirement))?.citation ??
      report.redFlags.find((item) => reason.includes(item.title))?.citation ??
      ( /closing|close/i.test(reason) ? report.dates.find((item) => item.id === "closing")?.citation ?? null : null);
    const blocker = report.hardBlockers.some((item) => reason.includes(item) || item.includes(reason));
    return toItem(`reason-${index}`, blocker ? "Blocking reason" : "Reason", reason, blocker ? "NO-GO" : "Check", citation, citation ? "verified" : "manual");
  });

  let verdict = report.verdict;
  if ((missing.length > 0 || report.compliance.some((item) => item.status !== "pass" && item.id.startsWith("missing-docs"))) && verdict === "GO") {
    verdict = "CONDITIONAL";
  }

  return {
    verdict,
    reasons,
    mandatory,
    preAward,
    postAward,
    missing,
    unconfirmed: unconfirmed.map((item) => toItem(item.id, item.requirement, item.detail, item.status, item.citation, "manual")),
    commercial,
    evaluation,
    confidence: {
      notRead: [
        ...(report.missingDocuments?.references ?? []),
        ...(report.unreadDocuments ?? []).map((item) => `Document not extracted: ${item}`),
        ...(report.unreadPages ?? []),
        ...(report.pagesNotAnalysed ? [`Pages not analysed: ${report.pagesNotAnalysed}`] : []),
      ],
      portalChecks: [
        "Tenders WA, VendorPanel or the principal portal may hold notices that were not uploaded.",
        "Addenda, clarifications and briefing registers need a manual portal check.",
        ...(report.compliance.some((item) => item.id === "portal")
          ? ["Vendor-portal prequalification cannot be verified from the uploaded PDFs."]
          : []),
      ],
      ocr: "Analysis uses extractable PDF text. Image-only or unreadable pages are rejected or left unverified, and are never scored as a pass.",
      assumptions: [
        "Insurance, licence and ISO answers come from the profile you entered. They are self-reported until a certificate is checked.",
        "BidCheck does not replace reading the tender documents.",
      ],
    },
  };
}

function toItem(
  id: string,
  title: string,
  detail: string,
  status: string | undefined,
  citation: Citation | null,
  evidence: "verified" | "manual",
): DecisionItem {
  return { id, title, detail, status, citation, evidence };
}
