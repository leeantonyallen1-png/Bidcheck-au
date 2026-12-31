import { questionsClosed } from "./current-actions";
import { isoDateFromValue } from "./normalised-date";
import { startsWithImperative } from "./imperatives";
import { documentsMatch, dueFromEvidence, quoteSupportsRequirement } from "./register-final";
import { sanitiseText } from "./text-hygiene";
import type { AnalysisReport, Citation, ComplianceItem, RedFlag, ScheduleItem } from "./types";

export type RegisterStatus =
  | "missing"
  | "required"
  | "to confirm"
  | "Met per profile: attach evidence"
  | "profile meets, evidence to attach"
  | "optional"
  | "conditional"
  | "n/a"
  | "historical"
  | "superseded";

export type InformationItem = {
  id: string;
  category: string;
  requirement: string;
  detail: string;
  source: string;
};

export type ActionRegisterRow = {
  id: string;
  priority: number;
  category: string;
  requirement: string;
  status: RegisterStatus;
  evidenceQuote: string;
  document: string;
  page: string;
  clause: string;
  sources: string;
  finding: string;
  action: string;
  owner: string;
  due: string;
  dueSort: string;
};

export function buildActionRegister(report: AnalysisReport): ActionRegisterRow[] {
  if (report.preview) return [];
  const rows: ActionRegisterRow[] = [];
  const used = new Set<string>();

  const formFields = report.compliance.filter((item) => item.id.startsWith("field-"));
  for (const item of report.compliance) {
    if (item.findingClass === "post_award" || item.id.startsWith("field-")) continue;
    const schedule = matchingSchedule(report.schedules, item.requirement) ?? matchingSchedule(report.schedules, item.title ?? "");
    const row = complianceRow(report, item, schedule);
    const fields = fieldsFor(formFields, row.requirement, schedule?.name);
    if (fields.length) {
      row.finding = sanitiseText(`${row.finding} Fields to complete: ${fields.map((field) => field.requirement).join("; ")}.`);
      row.action = sanitiseText(`Complete and sign ${schedule?.name ?? row.requirement}, including ${fields.map((field) => field.requirement.replace(/^Complete the /i, "").replace(/ field on .+$/i, "")).join(", ")}.`);
      row.evidenceQuote = sanitiseText(`${row.evidenceQuote} ${fields.map((field) => field.citation?.excerpt ?? field.requirement).join(" ")}`);
    }
    rows.push(row);
    used.add(item.id);
    if (schedule) {
      used.add(schedule.id);
      row.sources = joinSources(row.sources, sourceLabel(schedule.citation));
      row.finding = sanitiseText(`${row.finding} Returnable reference: ${schedule.name}.`);
    }
  }

  for (const schedule of report.schedules) {
    if (used.has(schedule.id)) continue;
    if (rows.some((row) => sameRequirement(row.requirement, schedule.name) || documentsMatch(row.requirement, schedule.name))) continue;
    rows.push(scheduleRow(report, schedule));
  }

  for (const flag of report.redFlags) {
    if (rows.some((row) => sameRequirement(row.requirement, flag.title))) {
      const existing = rows.find((row) => sameRequirement(row.requirement, flag.title));
      if (existing && flag.citation) existing.sources = joinSources(existing.sources, sourceLabel(flag.citation));
      continue;
    }
    rows.push(riskRow(report, flag));
  }

  const briefing = report.dates.find((date) => date.id === "briefing");
  if (briefing?.mandatory && !rows.some((row) => /attendance|briefing|site visit/i.test(row.requirement))) {
    const attended = Boolean(report.siteVisitAttended);
    const passed = datePassed(briefing.value, report);
    if (!passed || attended) {
      rows.push(finishRow(report, {
        id: "site-attendance",
        priority: 2,
        category: "Mandatory Submission Requirements",
        requirement: "Mandatory site briefing attendance",
        status: attended ? "Met per profile: attach evidence" : "required",
        citation: briefing.citation,
        sources: sourceLabel(briefing.citation),
        finding: attended
          ? "Met per profile: attach evidence of attendance at the mandatory briefing."
          : `Mandatory briefing attendance is required on ${briefing.value}.`,
        action: attended
          ? "Attach the briefing attendance evidence and retain attendance evidence."
          : "Attend the mandatory site briefing and retain attendance evidence.",
        owner: "operations/project manager",
        due: passed ? closingDue(report) : dateDue(briefing),
      }));
    }
  }

  const closing = report.dates.find((date) => date.id === "closing");
  if (closing && !datePassed(closing.value, report)) {
    rows.push(finishRow(report, {
      id: "date-closing",
      priority: 2,
      category: "Key date",
      requirement: "Tender closing",
      status: "required",
      citation: closing.citation,
      sources: sourceLabel(closing.citation),
      finding: `Tender closing is ${closing.value}.`,
      action: `Lodge the tender by ${closing.value}.`,
      owner: "admin",
      due: dateDue(closing),
    }));
  }

  return mergeDuplicateRows(rows)
    .map((row) => finaliseRow(report, row))
    .filter((row) => row.evidenceQuote && !/^No verbatim quote extracted/i.test(row.evidenceQuote) && row.page && quoteSupportsRequirement(row.requirement, `${row.evidenceQuote} ${row.finding}`))
    .sort(compareRows);
}

export function buildInformationItems(report: AnalysisReport): InformationItem[] {
  if (report.preview) return [];
  const items: InformationItem[] = [];
  for (const item of report.compliance.filter((row) => row.findingClass === "post_award")) {
    items.push({
      id: item.id,
      category: "Post-award",
      requirement: item.requirement,
      detail: item.detail,
      source: sourceLabel(item.citation),
    });
  }
  for (const date of report.dates) {
    if (datePassed(date.value, report) || date.supersededValue) {
      items.push({
        id: `date-${date.id}`,
        category: date.supersededValue ? "Superseded date" : "Historical date",
        requirement: date.label,
        detail: date.supersededValue ? `${date.label} is ${date.value}. The earlier value ${date.supersededValue} no longer applies.` : `${date.label} on ${date.value} has passed.`,
        source: sourceLabel(date.citation),
      });
    }
  }
  for (const item of report.evaluationCriteria ?? []) {
    items.push({
      id: item.id,
      category: "Evaluation criteria",
      requirement: item.criterion,
      detail: `${item.weighting}${item.supersededBy ? ` · weighting updated by ${item.supersededBy}` : ""}`,
      source: sourceLabel(item.citation),
    });
  }
  return items;
}

export function registerMatrixRows(report: AnalysisReport): string[][] {
  const label = report.fictionalSample || report.source === "sample" ? "FICTIONAL SAMPLE" : "";
  return [
    ["ID", "Priority", "Category", "Requirement", "Status", "Evidence", "Document", "Page", "Clause", "Action", "Owner", "Due", "Label"],
    ...buildActionRegister(report).map((row) => [
      row.id,
      String(row.priority),
      row.category,
      row.requirement,
      row.status,
      row.evidenceQuote,
      row.document,
      row.page,
      row.clause,
      row.action,
      row.owner,
      row.due,
      label,
    ]),
  ];
}

export function registerPlainText(report: AnalysisReport): string {
  const rows = buildActionRegister(report);
  const close = report.dates.find((item) => item.id === "closing");
  const lines = [
    `${report.verdict} — ${report.principal} — ${report.tenderTitle}`,
    close ? `Effective closing: ${closingLine(close)}` : "Effective closing: not extracted",
    "Suggested owners and internal dates are assignments for the bid team, not tender conditions.",
    "Priority 1 blockers, then mandatory returnables by due date, then commercial risks, then later obligations, then optional items.",
    "",
    "ID | Priority | Requirement | Status | Evidence | Action | Owner | Due",
  ];
  for (const row of rows) {
    lines.push(
      [
        row.id,
        `P${row.priority}`,
        row.requirement,
        row.status,
        evidenceCell(row),
        row.action,
        row.owner,
        row.due,
      ].join(" | "),
    );
  }
  lines.push("", "Decision support only. Verify every quote, page and clause against the original documents.");
  return lines.join("\n");
}

export function topRegisterActions(report: AnalysisReport, limit = 5): ActionRegisterRow[] {
  return buildActionRegister(report).filter((row) => row.priority <= 2).slice(0, limit);
}

export const buildHandoffRegister = buildActionRegister;
export const topHandoffActions = topRegisterActions;

function complianceRow(report: AnalysisReport, item: ComplianceItem, schedule: ScheduleItem | undefined): ActionRegisterRow {
  const citation = item.citation ?? schedule?.citation ?? null;
  const status = statusForCompliance(item, schedule);
  const requirement = fullRequirement(item, schedule);
  const sources = joinSources(sourceLabel(item.citation), schedule ? sourceLabel(schedule.citation) : "");
  return finishRow(report, {
    id: item.id,
    priority: priorityForCompliance(item, schedule, status),
    category: categoryForCompliance(item, schedule),
    requirement,
    status,
    citation,
    sources,
    finding: item.detail,
    action: actionForCompliance(report, item, schedule, requirement, status),
    owner: ownerFor(`${requirement} ${item.category} ${item.detail}`),
    due: dueForCompliance(report, item, schedule, status),
  });
}

function scheduleRow(report: AnalysisReport, schedule: ScheduleItem): ActionRegisterRow {
  const status = statusForSchedule(schedule);
  const requirement = schedule.name.replace(/\s+/g, " ").trim();
  return finishRow(report, {
    id: schedule.id,
    priority: status === "optional" || status === "conditional" ? 5 : 2,
    category: "Returnable",
    requirement,
    status,
    citation: schedule.citation,
    sources: sourceLabel(schedule.citation),
    finding: scheduleFinding(schedule, status),
    action: actionForSchedule(schedule, requirement, status),
    owner: ownerFor(requirement),
    due: status === "optional" || status === "conditional" ? optionalDue(report) : closingDue(report),
  });
}

function riskRow(report: AnalysisReport, flag: RedFlag): ActionRegisterRow {
  return finishRow(report, {
    id: flag.id,
    priority: 3,
    category: "Commercial risk",
    requirement: flag.title,
    status: "to confirm",
    citation: flag.citation,
    sources: sourceLabel(flag.citation),
    finding: flag.detail,
    action: actionForRisk(report, flag),
    owner: ownerFor(`${flag.title} ${flag.detail}`),
    due: workedBackDue(report, 2),
  });
}

function finishRow(
  report: AnalysisReport,
  input: {
    id: string;
    priority: number;
    category: string;
    requirement: string;
    status: RegisterStatus;
    citation: Citation | null;
    sources: string;
    finding: string;
    action: string;
    owner: string;
    due: string;
  },
): ActionRegisterRow {
  const citation = input.citation;
  return {
    id: input.id,
    priority: input.priority,
    category: input.category,
    requirement: sanitiseText(input.requirement),
    status: input.status,
    evidenceQuote: sanitiseText(citation?.excerpt?.trim() || "No verbatim quote extracted. Confirm against the original document."),
    document: citation?.fileName ?? report.fileName,
    page: citation?.page ? String(citation.page) : "",
    clause: citation?.clause?.trim() || (citation?.page === 1 ? "Cover page" : ""),
    sources: input.sources || sourceLabel(citation),
    finding: sanitiseText(input.finding),
    action: sanitiseText(input.action),
    owner: input.owner,
    due: sanitiseText(input.due || closingDue(report)),
    dueSort: isoDateFromValue(input.due) ?? "9999-99-99",
  };
}

function compareRows(left: ActionRegisterRow, right: ActionRegisterRow): number {
  if (left.priority !== right.priority) return left.priority - right.priority;
  if (left.priority === 2 && left.dueSort !== right.dueSort) return left.dueSort.localeCompare(right.dueSort);
  return left.requirement.localeCompare(right.requirement);
}

function statusForCompliance(item: ComplianceItem, schedule: ScheduleItem | undefined): RegisterStatus {
  if (schedule?.description?.startsWith("N/A")) return "n/a";
  if (schedule?.requiredStatus === "optional" || item.findingClass === "desirable") return "optional";
  if (schedule?.requiredStatus === "conditional" || item.condition || /if applicable|where subcontracting|if imported fill/i.test(`${item.requirement} ${item.detail} ${item.condition ?? ""}`)) return "conditional";
  if (item.attendanceReported || item.coverageComparison === "meets" || /profile says current|profile meets|marked on your profile/i.test(item.detail)) {
    return "Met per profile: attach evidence";
  }
  if (item.status === "missing" || item.findingClass === "missing_information") return "missing";
  if (schedule?.requiredStatus === "required" || item.findingClass === "hard_blocker") return "required";
  return "to confirm";
}

function statusForSchedule(schedule: ScheduleItem): RegisterStatus {
  if (schedule.description?.startsWith("N/A")) return "n/a";
  if (schedule.requiredStatus === "optional") return "optional";
  if (schedule.requiredStatus === "conditional" || !schedule.required || /if applicable|where subcontracting|if imported fill/i.test(`${schedule.name} ${schedule.description ?? ""} ${schedule.citation?.excerpt ?? ""}`)) return "conditional";
  if (/subcontract/i.test(schedule.name) && /if (?:the tenderer )?(?:subcontracts|proposes subcontractors|uses subcontractors)|if applicable/i.test(`${schedule.name} ${schedule.description ?? ""} ${schedule.citation?.excerpt ?? ""}`)) {
    return "conditional";
  }
  return "required";
}

function priorityForCompliance(item: ComplianceItem, schedule: ScheduleItem | undefined, status: RegisterStatus): number {
  if (status === "optional" || status === "conditional") return 5;
  if (status === "Met per profile: attach evidence") return 2;
  if (item.findingClass === "hard_blocker" || item.findingClass === "missing_information" || item.status === "missing") return 1;
  if (schedule?.requiredStatus === "required") return 2;
  if (item.findingClass === "commercial") return 3;
  if (item.findingClass === "pre_award" || item.findingClass === "post_award") return 4;
  return 2;
}

function categoryForCompliance(item: ComplianceItem, schedule: ScheduleItem | undefined): string {
  if (item.findingClass === "missing_information") return "Missing document";
  if (schedule) return "Returnable";
  if (item.findingClass === "hard_blocker") return "Mandatory Submission Requirements";
  if (item.findingClass === "pre_award") return "Pre-award";
  if (item.findingClass === "post_award") return "Post-award";
  if (item.findingClass === "unconfirmed_information") return "Unconfirmed";
  return item.category || "Compliance";
}

function fullRequirement(item: ComplianceItem, schedule: ScheduleItem | undefined): string {
  const base = (item.requirement || item.title || schedule?.name || "").replace(/\s+/g, " ").trim();
  const condition = item.condition?.trim();
  if (condition && !base.toLowerCase().includes(condition.toLowerCase())) return `${base} (${condition})`;
  return base;
}

function scheduleFinding(schedule: ScheduleItem, status: RegisterStatus): string {
  if (status === "optional") return `${schedule.name} is optional.`;
  if (status === "conditional") return `${schedule.name} is conditional${schedule.description ? `: ${schedule.description}` : "."}`;
  return `${schedule.name} is required with the tender.`;
}

function actionForCompliance(
  report: AnalysisReport,
  item: ComplianceItem,
  schedule: ScheduleItem | undefined,
  requirement: string,
  status: RegisterStatus,
): string {
  if (item.findingClass === "missing_information" || /not read|unread/i.test(requirement)) {
    if (/not read|unread/i.test(requirement)) return `Open ${requirement} and extract any requirement that was not read.`;
    if (/portal/i.test(requirement)) return "Check the issuing portal for notices and addenda that were not in the uploaded pack.";
    if (questionsClosed(report)) {
      return `Rely on the documents as they stand for ${requirement}, and record the pricing assumption or qualification used.`;
    }
    return `Obtain ${requirement} before pricing. If it cannot be obtained, record the pricing assumption used for ${requirement}.`;
  }
  if (status === "Met per profile: attach evidence") {
    return `Attach the evidence for ${requirement}.`;
  }
  if (/public liability|workers compensation|professional indemnity|motor vehicle|contract works|insurance/i.test(requirement)) {
    return `Attach the current certificate of currency for ${requirement}.`;
  }
  if (item.kind === "site_attendance" || item.kind === "attendance_evidence" || /attendance|site briefing|site inspection/i.test(requirement)) {
    const briefing = report.dates.find((date) => date.id === "briefing");
    if (briefing && datePassed(briefing.value, report)) {
      return item.attendanceReported
        ? `Profile says attended; retain attendance evidence for ${requirement}.`
        : `Confirm whether ${requirement} was attended and retain any attendance evidence.`;
    }
    return `Attend ${requirement} and keep the attendance record.`;
  }
  if (item.id === "abn") return "Enter the ABN, and the ACN if the tenderer is a company, on the required tender form.";
  if (schedule) return actionForSchedule(schedule, requirement, status);
  if (item.findingClass === "post_award") return `Diary ${requirement} as a post-award obligation and assign it before commencement.`;
  if (item.findingClass === "pre_award") return prefixedAction("Prepare", requirement, "for the pre-award check.");
  if (status === "optional") return `Include ${requirement} only if the tenderer chooses to offer it.`;
  if (status === "conditional") return prefixedAction("Complete", requirement, "only if the stated condition applies.");
  if (/complete the .+ field/i.test(item.detail)) return item.detail;
  return prefixedAction("Complete", requirement, "and lodge it with the tender.");
}

function actionForSchedule(schedule: ScheduleItem, requirement: string, status: RegisterStatus): string {
  const fields = schedule.lineItems?.filter(Boolean) ?? [];
  if (fields.length) {
    return prefixedAction("Complete", requirement, `including ${fields.join(", ")}, and lodge it with the tender.`);
  }
  if (status === "optional") return `Include ${requirement} only if the tenderer chooses to offer it.`;
  if (status === "conditional") return prefixedAction("Complete", requirement, "only if the stated condition applies.");
  return prefixedAction("Complete", requirement, "and lodge it with the tender by the closing time.");
}

function prefixedAction(verb: string, requirement: string, tail: string): string {
  if (startsWithImperative(requirement) || /^[A-Z][a-z]+\s+\S+/.test(requirement.trim()) && startsWithImperative(requirement)) {
    return `${requirement} ${tail}`.trim();
  }
  if (startsWithImperative(requirement)) return `${requirement} ${tail}`.trim();
  return `${verb} ${requirement} ${tail}`.trim();
}

function actionForRisk(report: AnalysisReport, flag: RedFlag): string {
  if (questionsClosed(report) && /clarif|question|departure/i.test(`${flag.title} ${flag.detail}`)) {
    return `Decide whether to state a departure on ${flag.title}, and record that decision in the tender.`;
  }
  if (/liquidated damages/i.test(flag.title)) return `Price the liquidated damages exposure in ${flag.title} and record the allowance used.`;
  if (/retention|security|bank guarantee/i.test(flag.title)) return `Confirm the security or retention amount for ${flag.title} and include it in the price.`;
  if (/unlimited|uncapped|limitation of liability/i.test(`${flag.title} ${flag.detail}`)) {
    return `Decide whether to qualify ${flag.title} and record the commercial position.`;
  }
  return `Price the commercial effect of ${flag.title} and record the assumption used.`;
}

function ownerFor(text: string): string {
  if (/safety|whs|ohs|hseq|environment|iso 45001|iso 14001|white card/i.test(text)) return "HSEQ";
  if (/insurance|certificate|retention|liquidated|indemnity|departure|contract|abn|acn|licence/i.test(text)) return "contracts/commercial";
  if (/practical completion|commencement|program|site attendance|briefing/i.test(text)) return "operations/project manager";
  if (/director|authorised officer|sign/i.test(text)) return "director";
  if (/portal|addendum|diary|lodg/i.test(text)) return "admin";
  return "estimator";
}

function dueForCompliance(
  report: AnalysisReport,
  item: ComplianceItem,
  schedule: ScheduleItem | undefined,
  status: RegisterStatus,
): string {
  if (status === "optional" || status === "conditional" || status === "n/a") return optionalDue(report);
  if (/questions|clarification/i.test(item.requirement)) {
    const questions = report.dates.find((date) => date.id === "questions");
    if (questions && !datePassed(questions.value, report)) return dateDue(questions);
  }
  if (item.kind === "site_attendance" || /briefing|site visit/i.test(item.requirement)) {
    const briefing = report.dates.find((date) => date.id === "briefing");
    if (briefing && !datePassed(briefing.value, report)) return dateDue(briefing);
  }
  if (/portal|registration|encrypt|encryption|key registration/i.test(`${item.requirement} ${item.detail}`)) return preCloseCutoffDue(report);
  if (item.findingClass === "missing_information" || /geotech|drawing|quote|pricing document|report/i.test(item.requirement)) return pricingDue(report);
  if (item.findingClass === "pre_award") return workedBackDue(report, 1);
  if (schedule?.requiredStatus === "required") return closingDue(report);
  return workedBackDue(report, 1);
}

function closingDue(report: AnalysisReport): string {
  const close = report.dates.find((item) => item.id === "closing");
  if (!close) return "Closing time not extracted";
  return dateDue(close);
}

function workedBackDue(report: AnalysisReport, daysBefore: number): string {
  const close = report.dates.find((item) => item.id === "closing");
  const iso = isoDateFromValue(close?.value ?? "");
  if (!close || !iso) return closingDue(report);
  const previous = new Date(`${iso}T00:00:00`);
  previous.setDate(previous.getDate() - daysBefore);
  const stamp = `${previous.getFullYear()}-${String(previous.getMonth() + 1).padStart(2, "0")}-${String(previous.getDate()).padStart(2, "0")}`;
  const time = close.time || close.value.match(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/i)?.[0] || "";
  const zone = close.timezone?.match(/\b(AWST|ACST|ACDT|AEST|AEDT)\b/i)?.[1] ?? close.timezone ?? "";
  if (report.assessmentDate && stamp <= report.assessmentDate) return `${dateDue(close)} (internal target before close)`;
  return [stamp, time, zone, "(internal target before close)"].filter(Boolean).join(" ");
}

function optionalDue(report: AnalysisReport): string {
  return `Optional — no pre-close target. Closing remains ${closingDue(report)}.`;
}

function preCloseCutoffDue(report: AnalysisReport): string {
  return pricingDue(report);
}

function earlierCutoffDue(report: AnalysisReport): string {
  const candidates = report.dates.filter((item) => item.id === "questions" || item.id === "briefing" || item.id === "closing");
  const open = candidates
    .filter((item) => !datePassed(item.value, report))
    .sort((left, right) => (isoDateFromValue(left.value) ?? "").localeCompare(isoDateFromValue(right.value) ?? ""));
  return open[0] ? dateDue(open[0]) : closingDue(report);
}

function pricingDue(report: AnalysisReport): string {
  const questions = report.dates.find((item) => item.id === "questions");
  const closeMinus = businessDaysBeforeClose(report, 5);
  const questionIso = questions && !datePassed(questions.value, report) ? isoDateFromValue(questions.value) : null;
  if (questionIso && closeMinus && questionIso <= closeMinus) return dateDue(questions!);
  if (closeMinus && (!report.assessmentDate || closeMinus > report.assessmentDate)) {
    const close = report.dates.find((item) => item.id === "closing");
    const time = close?.time || "";
    const zone = close?.timezone?.match(/\b(AWST|ACST|ACDT|AEST|AEDT)\b/i)?.[1] ?? "";
    return [closeMinus, time, zone].filter(Boolean).join(" ");
  }
  return earlierCutoffDue(report);
}

function businessDaysBeforeClose(report: AnalysisReport, days: number): string | null {
  const close = report.dates.find((item) => item.id === "closing");
  const iso = isoDateFromValue(close?.value ?? "");
  if (!iso) return null;
  const date = new Date(`${iso}T00:00:00`);
  let left = days;
  while (left > 0) {
    date.setDate(date.getDate() - 1);
    const day = date.getDay();
    if (day !== 0 && day !== 6) left -= 1;
  }
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function fieldsFor(fields: ComplianceItem[], requirement: string, scheduleName?: string): ComplianceItem[] {
  const haystack = `${requirement} ${scheduleName ?? ""}`.toLowerCase();
  return fields.filter((field) => {
    const form = field.citation?.clause?.toLowerCase() ?? "";
    const fieldText = `${field.requirement} ${field.citation?.excerpt ?? ""}`.toLowerCase();
    return (Boolean(form) && (haystack.includes(form) || form.includes("form of tender") && /form of tender|tender form/i.test(haystack)))
      || (/form of tender|tender form/i.test(haystack) && /form of tender|tender form/i.test(fieldText));
  });
}

function mergeDuplicateRows(rows: ActionRegisterRow[]): ActionRegisterRow[] {
  const kept: ActionRegisterRow[] = [];
  for (const row of rows) {
    const existing = kept.find((item) => sameRequirement(item.requirement, row.requirement) || documentsMatch(item.requirement, row.requirement));
    if (!existing) {
      kept.push(row);
      continue;
    }
    existing.sources = joinSources(existing.sources, row.sources);
    const existingScore = matchScore(existing.requirement, existing.evidenceQuote);
    const nextScore = matchScore(row.requirement, row.evidenceQuote);
    if (nextScore > existingScore && quoteSupportsRequirement(existing.requirement, row.evidenceQuote)) {
      existing.page = row.page;
      existing.document = row.document;
      existing.clause = row.clause;
      existing.evidenceQuote = row.evidenceQuote;
    }
  }
  return kept;
}

function dateDue(date: AnalysisReport["dates"][number]): string {
  const iso = isoDateFromValue(date.value);
  const time = date.time || date.value.match(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/i)?.[0] || "";
  const zone = date.timezone?.match(/\b(AWST|ACST|ACDT|AEST|AEDT)\b/i)?.[1] ?? date.value.match(/\b(AWST|ACST|ACDT|AEST|AEDT)\b/i)?.[1] ?? "";
  return [iso || date.value, time, zone].filter(Boolean).join(" ");
}

function datePassed(value: string, report: AnalysisReport): boolean {
  const due = isoDateFromValue(value);
  return Boolean(due && report.assessmentDate && due < report.assessmentDate);
}

function matchingSchedule(schedules: ScheduleItem[], requirement: string): ScheduleItem | undefined {
  return schedules.find((item) => sameRequirement(item.name, requirement));
}

function documentKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/\bschedule\s+[a-z0-9]+\b/g, " ")
    .replace(/\b(?:signed|completed|submit|submitted|the|and|returnable|mandatory)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function finaliseRow(report: AnalysisReport, row: ActionRegisterRow): ActionRegisterRow {
  const evidence = `${row.requirement} ${row.finding} ${row.evidenceQuote}`;
  let status = row.status;
  if (/\b(?:if applicable|where applicable|where subcontracting|if subcontracting|if imported fill|if the tenderer proposes)\b/i.test(evidence)) {
    status = /^N\/A|rules this condition out/i.test(row.finding) ? "n/a" : "conditional";
  }
  const trigger = evidence.match(/\b(?:if applicable|where applicable|where subcontracting|if subcontracting|if imported fill|if the tenderer proposes[^.]{0,40})/i)?.[0];
  const action = status === "conditional" && trigger
    ? `Conditional: required if ${trigger}.`
    : status === "n/a"
      ? `N/A: the profile rules out ${trigger ?? "this condition"}.`
      : row.action;
  const cutoff = /portal|encrypt|registration|questions|briefing|site visit|geotech|not attached|missing/i.test(evidence);
  const due = cutoff ? dueFromEvidence(report, evidence, row.due) : row.due;
  return { ...row, status, action, due, finding: status === "conditional" && trigger && !/conditional: required if/i.test(row.finding) ? `${row.finding} Conditional: required if ${trigger}.` : row.finding };
}

function matchScore(requirement: string, quote: string): number {
  return quoteSupportsRequirement(requirement, quote) ? 2 : 0;
}

function sameRequirement(left: string, right: string): boolean {
  const a = documentKey(left);
  const b = documentKey(right);
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  const leftTokens = new Set(a.split(" ").filter((token) => token.length > 3));
  const rightTokens = b.split(" ").filter((token) => token.length > 3);
  const overlap = rightTokens.filter((token) => leftTokens.has(token)).length;
  return overlap >= 2 && overlap >= Math.min(leftTokens.size, rightTokens.length);
}

function sourceLabel(citation: Citation | null | undefined): string {
  if (!citation) return "";
  return `${citation.fileName ?? "document"} p.${citation.page ?? "?"} ${citation.clause ?? ""}`.trim();
}

function joinSources(...values: string[]): string {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))].join("; ");
}

function evidenceCell(row: ActionRegisterRow): string {
  return `“${row.evidenceQuote}” ${row.document} p.${row.page || "?"} ${row.clause}`.trim();
}

function closingLine(close: AnalysisReport["dates"][number]): string {
  const zone = close.timezone?.match(/\b(AWST|ACST|ACDT|AEST|AEDT)\b/i)?.[1]?.toUpperCase();
  if (!zone || new RegExp(`\\b${zone}\\b`, "i").test(close.value)) return sanitiseText(close.value);
  return sanitiseText(`${close.value} ${zone}`);
}
