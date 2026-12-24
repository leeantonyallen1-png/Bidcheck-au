export type SampleBlock =
  | { kind: "kicker"; text: string }
  | { kind: "title"; text: string }
  | { kind: "heading"; text: string }
  | { kind: "para"; text: string }
  | { kind: "bullet"; text: string }
  | { kind: "meta"; text: string };

export type SamplePage = {
  title: string;
  blocks: SampleBlock[];
};

export const SAMPLE_FILE_NAME = "City-of-Wattlebank-RFT-2026-14-Harbourview.pdf";

export const SAMPLE_PAGES: SamplePage[] = [
  {
    title: "Cover",
    blocks: [
      { kind: "kicker", text: "CITY OF WATTLEBANK  ·  WESTERN AUSTRALIA" },
      { kind: "title", text: "REQUEST FOR TENDER" },
      { kind: "meta", text: "RFT 2026/14" },
      {
        kind: "title",
        text: "Road Rehabilitation and Street Lighting Upgrade — Harbourview Industrial Precinct",
      },
      {
        kind: "para",
        text: "The City of Wattlebank invites conforming tenders from suitably licensed civil and electrical contractors for pavement rehabilitation, drainage upgrades, and LED street lighting replacement within the Harbourview Industrial Precinct.",
      },
      { kind: "heading", text: "Tender closing" },
      {
        kind: "para",
        text: "Tenders close at 2:00 pm AWST on Thursday 18 March 2027. Late tenders will not be accepted.",
      },
      {
        kind: "para",
        text: "Lodgement: electronic submission via the City of Wattlebank Tender Portal. Hard copy lodgement is not accepted.",
      },
      {
        kind: "meta",
        text: "Principal: City of Wattlebank  ·  Contract form: AS 4000-1997 as amended",
      },
    ],
  },
  {
    title: "Key dates",
    blocks: [
      { kind: "heading", text: "1. Key dates and mandatory briefing" },
      { kind: "bullet", text: "Issue of Request for Tender: Monday 8 February 2027" },
      {
        kind: "bullet",
        text: "Mandatory tender briefing and site inspection: 10:00 am AWST, Thursday 18 February 2027, Harbourview Depot, 14 Port Road, Wattlebank WA 6168. Attendance is mandatory. A tender from a Respondent who did not attend the mandatory briefing will be set aside as non-conforming.",
      },
      {
        kind: "bullet",
        text: "Deadline for questions and requests for clarification: 5:00 pm AWST, Friday 5 March 2027. Questions lodged after this time will not be answered.",
      },
      {
        kind: "bullet",
        text: "Tender closing date and time: 2:00 pm AWST, Thursday 18 March 2027.",
      },
      { kind: "bullet", text: "Anticipated award of contract: April 2027." },
      { kind: "bullet", text: "Anticipated Date of Acceptance: May 2027." },
      {
        kind: "para",
        text: "Contract term: 18 months from the Date of Acceptance, with one 6-month extension exercisable at the Principal's sole discretion. The Defects Liability Period is 52 weeks from Practical Completion.",
      },
      {
        kind: "para",
        text: "All times in this Request for Tender are Australian Western Standard Time (AWST, UTC+8) unless stated otherwise.",
      },
    ],
  },
  {
    title: "Scope of works",
    blocks: [
      { kind: "heading", text: "2. Scope of works" },
      {
        kind: "para",
        text: "The Works comprise civil road rehabilitation and electrical street lighting upgrade on Harbourview Road, Foundry Street and Quay Link, including:",
      },
      { kind: "bullet", text: "Profiling and asphalt overlay of approximately 2.4 km of industrial pavement." },
      { kind: "bullet", text: "Replacement of failed kerbing, spoon drains and two culvert crossings." },
      { kind: "bullet", text: "Earthworks, subgrade improvement and reinstatement of driveways." },
      {
        kind: "bullet",
        text: "Removal of 86 existing high-pressure sodium luminaires and installation of City-approved LED street lights, including cabling, pits and switchboard upgrades.",
      },
      { kind: "bullet", text: "Traffic management, stakeholder notification and as-constructed survey." },
      {
        kind: "para",
        text: "The Contractor must hold, or engage a subcontractor who holds, a current Electrical Contractor Licence issued by Building and Energy, Department of Energy, Mines, Industry Regulation and Safety (WA). Electrical installation work must be supervised by a licensed electrician.",
      },
      {
        kind: "para",
        text: "This is a construct-only contract. Design responsibility for the lighting layout remains with the Principal's electrical engineer.",
      },
    ],
  },
  {
    title: "Conditions of tendering",
    blocks: [
      { kind: "heading", text: "3. Conditions of tendering" },
      {
        kind: "para",
        text: "Clause 3.1 Conforming tender. A conforming tender must include every returnable schedule listed in Section 6, be lodged before the closing time, and be signed by a person authorised to bind the Respondent.",
      },
      {
        kind: "para",
        text: "Clause 3.2 Identity. The Respondent must provide its legal name, ABN and, if a company, ACN. Tenders from entities without a current ABN will not be considered.",
      },
      {
        kind: "para",
        text: "Clause 3.3 WA presence. The City encourages tenders from Western Australian businesses. Respondents must state whether they are WA-based and whether they qualify as a Regional WA business under the WA Buy Local Policy.",
      },
      {
        kind: "para",
        text: "Clause 3.4 Canvassing. Canvassing of Councillors or City officers will result in the tender being set aside.",
      },
      {
        kind: "para",
        text: "Clause 3.5 Tender validity. Tenders must remain open for acceptance for 90 days after the closing date.",
      },
    ],
  },
  {
    title: "Insurance and compliance",
    blocks: [
      { kind: "heading", text: "4. Mandatory insurance, licences and systems" },
      {
        kind: "para",
        text: "Clause 4.1 Public Liability. The successful Respondent must hold Public Liability insurance of not less than $20 million ($20,000,000) per occurrence, covering the Works, and must provide a certificate of currency before award.",
      },
      {
        kind: "para",
        text: "Clause 4.2 Workers Compensation. The Respondent must hold Workers Compensation insurance as required by the Workers' Compensation and Injury Management Act 2023 (WA), covering all workers engaged on the Works.",
      },
      {
        kind: "para",
        text: "Clause 4.3 Professional Indemnity. Where the Respondent provides any design, survey or temporary works design, Professional Indemnity insurance of not less than $5 million must be held. PI is not required for construct-only delivery with no design responsibility.",
      },
      {
        kind: "para",
        text: "Clause 4.4 Licences. The Respondent must hold all licences required to perform the Works, including an Electrical Contractor Licence for the street lighting package. Civil contractors without an electrical licence must nominate a licensed electrical subcontractor in Schedule D.",
      },
      {
        kind: "para",
        text: "Clause 4.5 WHS. The Respondent must operate a WHS management system. ISO 45001 certification is desirable. ISO 9001 quality certification is desirable and will be considered in the qualitative evaluation.",
      },
      {
        kind: "para",
        text: "Clause 4.6 Construction induction. All workers on site must hold a current Construction Induction (White Card).",
      },
    ],
  },
  {
    title: "Evaluation and Buy Local",
    blocks: [
      { kind: "heading", text: "5. Evaluation, WA Buy Local and Regional Price Preference" },
      {
        kind: "para",
        text: "Tenders will be evaluated on compliance, qualitative criteria and price. The City is not bound to accept the lowest priced tender.",
      },
      {
        kind: "para",
        text: "The WA Buy Local Policy applies to this Request for Tender. Respondents must complete the Buy Local and Regional Business declaration.",
      },
      {
        kind: "para",
        text: "Regional Price Preference: a price preference of up to 5% may be applied to eligible Regional WA tenderers in accordance with the WA Buy Local Policy and the City's purchasing policy. Metro respondents should not assume a regional preference.",
      },
      { kind: "bullet", text: "Relevant experience and methodology — 25%" },
      { kind: "bullet", text: "Key personnel, plant and programme — 20%" },
      { kind: "bullet", text: "WHS, quality and environmental management — 15%" },
      { kind: "bullet", text: "Price — 40%" },
    ],
  },
  {
    title: "Returnable schedules",
    blocks: [
      { kind: "heading", text: "6. Returnable schedules and forms" },
      {
        kind: "para",
        text: "The following returnable schedules must be completed and lodged with the tender. Failure to submit a mandatory returnable schedule may render the tender non-conforming.",
      },
      { kind: "bullet", text: "Schedule A — Form of Tender (mandatory)" },
      { kind: "bullet", text: "Schedule B — Pricing Schedule and Schedule of Rates (mandatory)" },
      { kind: "bullet", text: "Schedule C — Respondent Information, ABN/ACN and contact details (mandatory)" },
      { kind: "bullet", text: "Schedule D — Licences, nominated subcontractors and key personnel (mandatory)" },
      { kind: "bullet", text: "Schedule E — Insurance certificates of currency (mandatory)" },
      { kind: "bullet", text: "Schedule F — WHS and ISO management systems (mandatory)" },
      { kind: "bullet", text: "Schedule G — Relevant experience and referees (mandatory)" },
      { kind: "bullet", text: "Schedule H — Construction programme and methodology (mandatory)" },
      { kind: "bullet", text: "Schedule I — WA Buy Local and Regional Price Preference declaration (mandatory)" },
      { kind: "bullet", text: "Schedule J — Conflict of interest and canvassing declaration (mandatory)" },
      { kind: "bullet", text: "Schedule K — Departures from the Conditions of Contract (if any)" },
      {
        kind: "para",
        text: "Each returnable schedule must be submitted as a separate PDF, clearly named with the RFT number and schedule letter.",
      },
    ],
  },
  {
    title: "Contract conditions",
    blocks: [
      { kind: "heading", text: "7. Conditions of Contract and commercial terms" },
      {
        kind: "para",
        text: "Clause 7.1 The Contract will be AS 4000-1997 General Conditions of Contract, as amended by the Principal's Special Conditions of Contract. AS 2124 is not used for this engagement.",
      },
      {
        kind: "para",
        text: "Clause 7.2 Liquidated damages: $2,500 per day for each day of delay after the Date for Practical Completion, capped at 10% of the Contract Sum.",
      },
      {
        kind: "para",
        text: "Clause 7.3 Security and retention: the Principal will retain 5% of each progress payment as cash retention, up to a maximum retention of 5% of the Contract Sum. An unconditional bank guarantee from an Australian trading bank is accepted in lieu of cash retention.",
      },
      {
        kind: "para",
        text: "Clause 7.4 Release of security: 50% of retention or the bank guarantee value at Practical Completion, and the balance at the end of the Defects Liability Period.",
      },
      {
        kind: "para",
        text: "Clause 7.5 Indemnity: the Contractor indemnifies the Principal against claims arising out of the Works, including personal injury and property damage, except to the extent caused by the Principal's negligence. The indemnity is not capped.",
      },
      {
        kind: "para",
        text: "Clause 7.6 Payment terms: 20 Business Days from a valid payment claim under the Building and Construction Industry (Security of Payment) Act 2021 (WA).",
      },
      {
        kind: "para",
        text: "Clause 7.7 The programme allows a tight turnaround: Works must reach Practical Completion within 16 weeks of site possession, including a 3-week lighting shutdown window.",
      },
    ],
  },
  {
    title: "Lodgement",
    blocks: [
      { kind: "heading", text: "8. Lodgement instructions" },
      {
        kind: "para",
        text: "Tenders must be lodged electronically before 2:00 pm AWST on Thursday 18 March 2027. The portal will lock at the closing time. Respondents should allow time for upload of all returnable schedules.",
      },
      {
        kind: "para",
        text: "The City of Wattlebank will issue addenda only through the tender portal. Respondents are responsible for checking the portal before lodgement.",
      },
      {
        kind: "para",
        text: "Enquiries: Procurement Officer, City of Wattlebank, procurement@wattlebank.wa.gov.example. This sample document is a fictional training RFT prepared for BidCheck AU demonstration. It is not a live government tender.",
      },
    ],
  },
];
