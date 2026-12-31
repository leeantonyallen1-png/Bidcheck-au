const BOILERPLATE = /\b(?:All Agencies|All Organisations|All Organizations|All Sites|Prequalification References|Licence References|License References|Contacts and Dates|fictitious|fictional|for testing|not real|any resemblance|sample only|not a live tender)\b/i;

export function deriveTitle(value: string): string {
  let next = (value ?? "").replace(/\s+/g, " ").trim();
  next = next.replace(/^(?:Request for Tender|Invitation to Tender|Invitation to Quote|Subcontract(?:or)? Invitation|Conditions of Tendering|Returnable Schedules)\s*[:\-]?\s*/i, "");
  const cue = next.search(BOILERPLATE);
  const disclaimerTail = cue >= 0 ? next.slice(cue) : "";
  const trailingDisclaimer = cue > 12 && (/\b(?:All Agencies|All Organisations|All Organizations|Prequalification References|Licence References|License References)\b/i.test(disclaimerTail) || /\b(?:fictitious|fictional|for testing|not real|any resemblance|sample only)\b/i.test(disclaimerTail) && /\b(?:are|is|only|resemblance)\b/i.test(disclaimerTail));
  if (trailingDisclaimer) next = next.slice(0, cue);
  next = next.replace(/[\s,;:–—-]+$/g, "").trim();
  next = next.split(/(?<=\.)\s+/)[0]?.trim() || next;
  next = titleCase(next);
  if (!next) return "Untitled Request for Tender";
  if (next.length <= 70) return next;
  const slice = next.slice(0, 69);
  const space = slice.lastIndexOf(" ");
  const clipped = (space > 12 ? slice.slice(0, space) : slice).replace(/[\s,;:–—-]+$/g, "").trim();
  return `${clipped}…`;
}

function titleCase(value: string): string {
  return value.replace(/\b([A-Za-z][A-Za-z'’-]*)\b/g, (word) => {
    if (/^(of|and|the|for|to|in|on|a|an)$/i.test(word)) return word.toLowerCase();
    if (/^[A-Z0-9-]{2,}$/.test(word)) return word;
    return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
  }).replace(/^[a-z]/, (letter) => letter.toUpperCase());
}
