const PORTALS = [
  "Tenderlink",
  "VendorPanel",
  "Tenders WA",
  "Tenders VIC",
  "QTenders",
  "buy.nsw",
  "eProcure",
  "SAP Ariba",
  "Ariba",
];

export function detectTenderPortal(text: string): string | null {
  const hit = PORTALS.find((name) => new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i").test(text));
  return hit ?? null;
}

export function portalLabel(portal: string | null | undefined): string {
  return portal?.trim() || "the buyer's tender portal";
}
