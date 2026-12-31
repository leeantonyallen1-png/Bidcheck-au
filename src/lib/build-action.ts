import { startsWithImperative } from "./imperatives";
import { outputGuardIssues } from "./output-guard";

export type ActionRequest = {
  requirement: string;
  status: string;
  category: string;
  finding?: string;
  sourceAction?: string | null;
  trigger?: string | null;
  cutoff?: string | null;
  fields?: string[];
  questionsClosed?: boolean;
};

export function buildAction(row: ActionRequest): string {
  const source = row.sourceAction?.replace(/\s+/g, " ").trim() ?? "";
  if (source && startsWithImperative(source) && outputGuardIssues(source).length === 0 && !/^(Complete|Prepare)\b/i.test(source)) {
    return ensureStop(source);
  }
  const name = row.requirement.replace(/\s+/g, " ").trim();
  const trigger = row.trigger?.replace(/\s+/g, " ").trim() || "the stated condition applies";
  if (row.status === "n/a") return ensureStop(`Mark ${name} as N/A because the profile rules out ${trigger}`);
  if (row.status === "conditional" || row.category === "Returnable" && row.status === "conditional") {
    return ensureStop(`If ${trigger}, sign and lodge ${name}; otherwise mark N/A`);
  }
  if (row.status === "optional") return ensureStop(`Include ${name} only if the tenderer chooses to offer it`);
  if (row.status === "Met per profile: attach evidence" || row.status === "profile meets, evidence to attach") {
    if (/attendance|briefing|site visit|site inspection/i.test(name)) {
      return ensureStop(`Attach the attendance evidence and retain attendance evidence for ${name}`);
    }
    return ensureStop(`Attach the evidence for ${name}`);
  }
  if (/missing document/i.test(row.category) || row.status === "missing") {
    if (row.questionsClosed) return ensureStop(`Rely on the documents as they stand for ${name}, and record the pricing assumption or qualification used`);
    return ensureStop(`Obtain and attach ${name}`);
  }
  if (/portal|registration|encrypt|encryption/i.test(`${name} ${row.category} ${row.finding ?? ""}`)) {
    return ensureStop(`Verify ${name} before ${row.cutoff || "the registration cutoff"}`);
  }
  if (/returnable|schedule|form of tender|tender form/i.test(`${row.category} ${name}`) || row.fields?.length) {
    const fields = row.fields?.length ? `, including ${row.fields.join(", ")}` : "";
    return ensureStop(`Sign and lodge ${name}${fields} with the tender`);
  }
  if (/insurance|public liability|workers compensation|professional indemnity|motor vehicle/i.test(name)) {
    return ensureStop(`Attach the current certificate of currency for ${name}`);
  }
  if (/attendance|briefing|site visit|site inspection/i.test(name)) {
    return ensureStop(`Attend ${name} and keep the attendance record`);
  }
  if (/commercial risk/i.test(row.category)) return ensureStop(`Price the commercial effect of ${name} and record the assumption used`);
  if (/key date|closing/i.test(`${row.category} ${name}`)) return ensureStop(`Lodge the tender by ${row.cutoff || "the closing time"}`);
  if (/pre-award/i.test(row.category)) return ensureStop(`Arrange ${name} before award`);
  if (row.status === "to confirm") return ensureStop(`Confirm ${name} against the tender documents`);
  return ensureStop(`Lodge ${name} with the tender`);
}

function ensureStop(value: string): string {
  const next = value.replace(/\s+/g, " ").trim();
  return /[.!?]$/.test(next) ? next : `${next}.`;
}
