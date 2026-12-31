export const IMPERATIVE_VERBS = [
  "Complete",
  "Prepare",
  "Submit",
  "Provide",
  "Keep",
  "State",
  "Register",
  "Attach",
  "Confirm",
  "Lodge",
  "Acknowledge",
  "Sign",
  "Obtain",
  "Nominate",
  "Arrange",
  "Review",
  "Price",
  "Include",
  "Maintain",
  "Hold",
  "Supply",
  "Declare",
  "Upload",
  "Return",
  "Enter",
  "Diary",
  "Attend",
  "Check",
  "Record",
  "Decide",
  "Verify",
  "Enclose",
  "Mark",
  "Rely",
  "Fill",
  "Open",
];

const VERB = IMPERATIVE_VERBS.join("|");

export function startsWithImperative(value: string): boolean {
  return new RegExp(`^(?:${VERB})\\b`, "i").test(value.trim());
}

export function collapseLeadingVerbs(value: string): string {
  const pattern = new RegExp(`^(${VERB})\\s+(${VERB})\\b`, "i");
  let next = value.trim();
  while (pattern.test(next)) next = next.replace(pattern, "$2");
  return next;
}
