import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const ROOT = path.resolve("public/challenge-packs");
const LABEL = "FICTIONAL SAMPLE - not a real tender";

const packs = [
  {
    id: "civil-infrastructure",
    files: [
      {
        name: "01-Conditions-of-Tendering.pdf",
        pages: [
          [
            "Shire of Wattleford",
            "Request for Tender",
            "RFT WF-2027-14: Kestrel Road Reconstruction",
            "Principal: Shire of Wattleford",
            "ABN 00 000 000 101 (fictional)",
            "Contact: Mira Chen, Procurement Officer",
            "Western Australia. Times are AWST.",
            "",
            "Clause 1.1 Invitation",
            "The Shire of Wattleford invites tenders for the reconstruction of Kestrel Road,",
            "including pavement, drainage and line marking, between chainage 0 and 2.4 km.",
            "",
            "Clause 2.1 Closing",
            "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
            "Late tenders will not be accepted.",
            "",
            "Clause 2.4 Questions",
            "The deadline for questions is 5:00pm AWST on Thursday 11 March 2027.",
          ],
          [
            "Clause 3.1 Lodgement",
            "Tenders must be lodged through the Shire tender portal before the Deadline.",
            "A signed acknowledgement of every issued addendum is mandatory at submission.",
            "The tender is non-conforming if the signed addendum acknowledgement is omitted at close.",
            "",
            "Clause 3.4 Returnables",
            "The tenderer must lodge every returnable schedule listed in the Schedule of",
            "Returnable Schedules with the tender.",
            "",
            "Clause 4.2 Local content",
            "A WA Buy Local declaration is required with the tender.",
            "Regional Price Preference may apply to eligible regional tenderers.",
            "",
            "Clause 5.1 ABN",
            "The tenderer must state a current ABN on the Form of Tender.",
          ],
        ],
      },
      {
        name: "02-Specification-Extract.pdf",
        pages: [
          [
            "Shire of Wattleford — Specification extract",
            "RFT WF-2027-14 Kestrel Road Reconstruction",
            "",
            "Clause 6.1 Scope",
            "Reconstruct the existing seal, replace failed pavement, install kerb and",
            "drainage pits, and reinstate line marking. Practical completion within 16 weeks.",
            "Time is of the essence.",
            "",
            "Clause 6.4 Site induction",
            "The Principal site induction is required before work starts.",
            "Every worker must hold a current White Card.",
            "",
            "Clause 6.8 Traffic",
            "The contractor must maintain local access and submit a traffic management plan",
            "before mobilisation. This plan is a pre-award deliverable, not a lodgement form.",
          ],
        ],
      },
      {
        name: "03-Returnable-Schedules.pdf",
        pages: [
          [
            "Schedule of Returnable Schedules",
            "RFT WF-2027-14",
            "",
            "Schedule A — Form of Tender (mandatory at submission)",
            "Schedule B — Pricing Schedule (mandatory at submission)",
            "Schedule C — Compliance and insurance response (mandatory at submission)",
            "Schedule D — Licences and key personnel (mandatory at submission)",
            "Schedule E — Work health and safety response (mandatory at submission)",
            "Schedule F — Signed addendum acknowledgement (mandatory at submission)",
            "",
            "Clause 7.1 Completeness",
            "Omitting a mandatory returnable schedule makes the tender non-conforming.",
          ],
        ],
      },
      {
        name: "04-Pricing-Schedule.pdf",
        pages: [
          [
            "Schedule B — Pricing Schedule",
            "RFT WF-2027-14 Kestrel Road Reconstruction",
            "",
            "Item 1 Establishment and traffic management — lump sum",
            "Item 2 Pavement reconstruction — square metres",
            "Item 3 Drainage pits and pipes — lump sum",
            "Item 4 Asphalt wearing course — tonnes",
            "Item 5 Line marking and signs — lump sum",
            "",
            "Clause 8.2 Price basis",
            "Prices are lump sum and schedule rates in Australian dollars.",
            "The pricing schedule must be lodged with the tender at submission.",
            "Do not qualify the price. A qualified price may be set aside.",
          ],
        ],
      },
      {
        name: "05-Special-Conditions.pdf",
        pages: [
          [
            "Special Conditions of Contract",
            "RFT WF-2027-14",
            "The General Conditions of Contract are the Australian Standard AS 2124-1992,",
            "as amended by these Special Conditions of Contract.",
            "",
            "Clause 9.1 Liquidated damages",
            "Liquidated damages are $2,500 per day or part day.",
            "",
            "Clause 9.2 Security and retention",
            "The contractor shall provide security of 5% by bank guarantee.",
            "Retention is 5% of the contract sum until the end of the defects period.",
            "",
            "Clause 9.3 Payment terms",
            "Payment claims are assessed within 15 business days. Payment is 30 days",
            "from the date the Superintendent certifies the claim.",
          ],
          [
            "Clause 9.4 Public Liability",
            "Public Liability insurance of not less than $20 million is required.",
            "The certificate of currency is required before award, not at tender submission.",
            "",
            "Clause 9.5 Workers Compensation",
            "Workers Compensation insurance as required by the Workers Compensation and",
            "Injury Management Act 2023 (WA) is required before award.",
            "",
            "Clause 9.6 Professional Indemnity",
            "Professional Indemnity insurance is not required for this construct-only roadworks.",
            "",
            "Clause 9.7 Contract works",
            "Contract works insurance of not less than the contract sum plus 15% is required",
            "before commencement.",
            "",
            "Clause 9.8 ISO 45001",
            "ISO 45001 certification is desirable and will be considered in the qualitative assessment.",
            "",
            "Clause 9.9 Indemnity",
            "The contractor indemnifies the Principal against claims arising from the Works.",
          ],
        ],
      },
      {
        name: "06-Addendum-1.pdf",
        pages: [
          [
            "Addendum 1",
            "Shire of Wattleford — RFT WF-2027-14",
            "Issued by Mira Chen, Procurement Officer.",
            "",
            "Clause 2.1 Closing date amended",
            "Tenders close at 2:00pm AWST on Thursday 25 March 2027.",
            "This closing date replaces the date in the Conditions of Tendering.",
            "",
            "Clause 9.8 ISO 45001 amended",
            "ISO 45001 certification is mandatory at tender submission.",
            "A tender that does not hold current ISO 45001 is non-conforming if omitted at close.",
            "",
            "Clause 3.1 Acknowledgement",
            "Return signed acknowledgement of Addendum 1 with the tender.",
            "A signed acknowledgement of every issued addendum is mandatory at submission.",
          ],
        ],
      },
    ],
  },
  {
    id: "mining-services",
    files: [
      {
        name: "01-Invitation-and-Conditions.pdf",
        pages: [
          [
            "Redmesa Resources Pty Ltd",
            "ABN 00 000 000 202 (fictional)",
            "Request for Tender",
            "RFT RM-PIL-2027-08: Pilbara shutdown support services",
            "Principal: Redmesa Resources Pty Ltd",
            "Contact: Jonah Pell, Contracts Lead",
            "Site: fictional Harrier mine, Pilbara, Western Australia. Times AWST.",
            "",
            "Clause 1.1 Scope",
            "Provide mechanical shutdown support, trade labour and supervision at the",
            "Harrier mine during the 2027 shutdown window.",
            "",
            "Clause 2.1 Closing",
            "Tenders close at 4:00pm AWST on Thursday 8 April 2027.",
            "",
            "Clause 2.3 Portal",
            "Tenderers must hold a current prequalification on the Redmesa vendor portal",
            "before the tender can be lodged. Portal status is checked at submission.",
            "The prequalification portal requirement is mandatory at lodgement.",
          ],
          [
            "Clause 3.2 Insurance at issue",
            "Public Liability insurance of not less than $20 million is required before award.",
            "Professional Indemnity insurance of not less than $5 million is required before award.",
            "Workers Compensation insurance is required before award.",
            "",
            "Clause 3.6 Acknowledgement",
            "A signed acknowledgement of every issued addendum is mandatory at submission.",
          ],
        ],
      },
      {
        name: "02-Site-Access-Induction-FIFO.pdf",
        pages: [
          [
            "Site access, induction and FIFO",
            "RFT RM-PIL-2027-08",
            "",
            "Clause 4.1 Site induction",
            "The Principal site induction is mandatory before any person enters the mine.",
            "Induction is completed after award and before mobilisation.",
            "",
            "Clause 4.2 MSIC-style clearance",
            "Every person attending site must hold a current site security clearance",
            "equivalent to an MSIC-style clearance before mobilisation.",
            "",
            "Clause 4.3 FIFO and camp",
            "The contractor must price FIFO flights and camp accommodation.",
            "Camp rooms are allocated by the Principal and are not guaranteed.",
            "",
            "Clause 4.4 Fatigue management",
            "A fatigue management plan is mandatory before mobilisation.",
            "Rostered hours must not exceed the Principal fatigue standard.",
            "",
            "Clause 4.5 White Card",
            "Every worker must hold a current White Card.",
          ],
        ],
      },
      {
        name: "03-WHS-PCBU-Returnables.pdf",
        pages: [
          [
            "WHS and returnable schedules",
            "RFT RM-PIL-2027-08",
            "",
            "Clause 5.1 PCBU duties",
            "The contractor is a PCBU for the shutdown work.",
            "Schedule WHS-1 — PCBU WHS management plan is mandatory at submission.",
            "",
            "Schedule A — Form of Tender (mandatory at submission)",
            "Schedule B — Schedule of rates (mandatory at submission)",
            "Schedule C — Insurance and licences (mandatory at submission)",
            "Schedule D — Signed addendum acknowledgement (mandatory at submission)",
            "",
            "Clause 5.4 ISO",
            "ISO 45001 certification is mandatory at tender submission.",
            "ISO 9001 certification is desirable.",
          ],
        ],
      },
      {
        name: "04-Commercial-Terms.pdf",
        pages: [
          [
            "Commercial terms",
            "RFT RM-PIL-2027-08",
            "Special Conditions of Contract apply to this services package.",
            "",
            "Clause 11.1 Indemnity",
            "The contractor must indemnify the Principal. The indemnity is not capped.",
            "This is an unlimited indemnity and a hold harmless obligation.",
            "",
            "Clause 11.2 Consequential loss",
            "The contractor is liable for consequential loss, including lost production,",
            "and that liability is not excluded.",
            "",
            "Clause 11.3 Limitation of liability",
            "There is no cap on the contractor liability. Liability is unlimited.",
            "",
            "Clause 11.4 Payment",
            "Payment is 45 days from a valid tax invoice. Set-off may be applied",
            "against any amount the Principal says is owing.",
            "",
            "Clause 11.5 Liquidated damages",
            "Liquidated damages of $8,000 per day apply to late remobilisation.",
          ],
        ],
      },
      {
        name: "05-Addendum-1.pdf",
        pages: [
          [
            "Addendum 1",
            "Redmesa Resources Pty Ltd — RFT RM-PIL-2027-08",
            "Issued by Jonah Pell, Contracts Lead.",
            "",
            "Clause 4.6 Mandatory site visit",
            "A mandatory site visit will be held at the Harrier mine.",
            "Mandatory site visit: Thursday 10 December 2026 at 9:00am AWST.",
            "A tenderer who did not attend the mandatory site visit is non-conforming.",
            "",
            "Return signed acknowledgement of Addendum 1 with the tender.",
          ],
        ],
      },
      {
        name: "06-Addendum-2.pdf",
        pages: [
          [
            "Addendum 2",
            "Redmesa Resources Pty Ltd — RFT RM-PIL-2027-08",
            "",
            "Clause 3.2 Insurance amended",
            "Public Liability insurance of not less than $50 million must be held at tender submission.",
            "Professional Indemnity insurance of not less than $10 million must be held at tender submission.",
            "A tender without those certificates at lodgement is non-conforming if omitted at close.",
            "These limits replace the insurance limits in the Invitation and Conditions.",
            "",
            "Return signed acknowledgement of Addendum 2 with the tender.",
            "A signed acknowledgement of every issued addendum is mandatory at submission.",
          ],
        ],
      },
    ],
  },
  {
    id: "industrial-maintenance",
    files: [
      {
        name: "01-Panel-Invitation.pdf",
        pages: [
          [
            "Harbourline Processing Pty Ltd",
            "ABN 00 000 000 303 (fictional)",
            "Request for Tender",
            "RFT HP-2027-03: Shutdown and maintenance panel",
            "Principal: Harbourline Processing Pty Ltd",
            "Contact: Sera Holt, Shutdown Planner",
            "Plant: fictional Harbourline processing plant, Kwinana, Western Australia. AWST.",
            "",
            "Clause 1.1 Panel",
            "Harbourline invites tenders for a shutdown and maintenance panel.",
            "The panel term is three years, with two options to extend by one year each.",
            "",
            "Clause 2.1 Closing",
            "Tenders close at 2:00pm AWST on Thursday 15 April 2027.",
            "",
            "Clause 2.6 Missing attachment",
            "Attachment C Isolation and Permit Procedure is issued separately and is not bound in this pack.",
            "Tenderers must read Attachment C before pricing isolations.",
          ],
          [
            "Clause 3.1 Licences",
            "The tenderer must hold a current Electrical Contractor licence at tender submission.",
            "The electrical contractor licence is mandatory at lodgement.",
            "High-risk work licences are mandatory at tender submission for the nominated crew.",
            "",
            "Clause 3.4 Systems",
            "ISO 45001 certification is mandatory at tender submission.",
            "ISO 9001 certification is mandatory at tender submission.",
            "",
            "Clause 3.8 Acknowledgement",
            "A signed acknowledgement of every issued addendum is mandatory at submission.",
          ],
        ],
      },
      {
        name: "02-Schedule-of-Rates.pdf",
        pages: [
          [
            "Schedule of rates",
            "RFT HP-2027-03",
            "",
            "Schedule A — Form of Tender (mandatory at submission)",
            "Schedule B — Schedule of rates (mandatory at submission)",
            "Schedule C — Licences and ISO certificates (mandatory at submission)",
            "Schedule D — Signed addendum acknowledgement (mandatory at submission)",
            "",
            "Clause 6.1 Rates",
            "Tenderers must price the schedule of rates for mechanical fitters, electricians,",
            "and supervisors. Rates are fixed for the first year of the panel term.",
            "",
            "Clause 6.4 Insurance",
            "Public Liability insurance of not less than $20 million is required before award.",
            "Workers Compensation insurance is required before award.",
          ],
        ],
      },
      {
        name: "03-KPIs-and-Licences.pdf",
        pages: [
          [
            "KPIs, abatement and licences",
            "RFT HP-2027-03",
            "Special Conditions of Contract apply to the panel.",
            "",
            "Clause 8.1 KPIs",
            "Monthly KPIs cover response time, permit compliance and rework.",
            "",
            "Clause 8.2 Abatement",
            "KPI abatement of up to 10% of the monthly fee applies if response-time KPIs are missed.",
            "",
            "Clause 8.3 High-risk work",
            "High-risk work licences for scaffolding, dogging and rigging must be current.",
            "",
            "Clause 8.5 Payment",
            "Payment is 30 days from the end of the month in which the claim is approved.",
            "",
            "Clause 8.6 Indemnity",
            "The contractor indemnifies Harbourline for personal injury and property damage",
            "arising from the panel services.",
          ],
        ],
      },
      {
        name: "04-Addendum-1.pdf",
        pages: [
          [
            "Addendum 1",
            "Harbourline Processing Pty Ltd — RFT HP-2027-03",
            "Issued by Sera Holt, Shutdown Planner.",
            "",
            "Clause 2.1 Closing date amended",
            "Tenders close at 2:00pm AWST on Thursday 22 April 2027.",
            "This closing date replaces the date in the Panel Invitation.",
            "",
            "Clause 8.2 Abatement amended",
            "KPI abatement is increased to 15% of the monthly fee.",
            "",
            "Return signed acknowledgement of Addendum 1 with the tender.",
            "A signed acknowledgement of every issued addendum is mandatory at submission.",
          ],
        ],
      },
    ],
  },
];

function wrap(text, width) {
  if (!text) return [""];
  const words = text.split(/\s+/);
  const lines = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length > width) {
      if (current) lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines;
}

async function writePdf(filePath, pages) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  pages.forEach((lines, index) => {
    const page = pdf.addPage([595, 842]);
    page.drawText(LABEL, { x: 40, y: 812, size: 9, font: bold, color: rgb(0.7, 0.15, 0.15) });
    page.drawLine({ start: { x: 40, y: 804 }, end: { x: 555, y: 804 }, thickness: 0.6, color: rgb(0.7, 0.15, 0.15) });
    let y = 784;
    for (const line of lines) {
      const chunks = wrap(line, 92);
      for (const chunk of chunks) {
        const heading = /^(Clause|Schedule|Addendum|Special Conditions|RFT |Shire |Redmesa|Harbourline|Request)/.test(chunk);
        page.drawText(chunk, {
          x: 40,
          y,
          size: heading ? 11 : 10,
          font: heading ? bold : font,
          color: rgb(0.08, 0.1, 0.16),
        });
        y -= 14;
      }
    }
    page.drawText(`${LABEL}  ·  Page ${index + 1} of ${pages.length}`, {
      x: 40,
      y: 28,
      size: 8,
      font,
      color: rgb(0.7, 0.15, 0.15),
    });
  });
  const bytes = await pdf.save();
  await writeFile(filePath, bytes);
}

for (const pack of packs) {
  const dir = path.join(ROOT, pack.id);
  await mkdir(dir, { recursive: true });
  for (const file of pack.files) {
    await writePdf(path.join(dir, file.name), file.pages);
  }
}

console.log(`Wrote ${packs.length} challenge packs to ${ROOT}`);
