"use client";

import { buildDecisionBrief } from "@/lib/decision-brief";
import { buildActionRegister } from "@/lib/handoff-register";
import { plainDecisionReason } from "@/lib/report-facts";
import type { AnalysisReport, Citation } from "@/lib/types";

export function DecisionBriefPanel({
  report,
  onJump,
}: {
  report: AnalysisReport;
  onJump?: (citation: Citation) => void;
}) {
  const brief = buildDecisionBrief(report);
  const register = buildActionRegister(report);
  return (
    <section className="decision-brief" id="decision">
      <h2>Decision-ready result</h2>
      <p>
        <strong>{brief.verdict}</strong> — {plainDecisionReason(report.reasons[0] ?? "")}
      </p>
      <p className="muted">Verify every citation against the original document. This is not a guarantee of compliance or tender success.</p>
      <BriefSection title="Recommendation reasons" items={brief.reasons} onJump={onJump} />
      <BriefSection title="Mandatory Submission Requirements" items={brief.mandatory.map((item) => ({ ...item, status: register.find((row) => row.id === item.id)?.status ?? item.status }))} onJump={onJump} />
      <BriefSection title="Pre-Award Conditions" items={brief.preAward} onJump={onJump} />
      <BriefSection title="Post-award / pre-commencement" items={brief.postAward} onJump={onJump} empty="No post-award conditions were extracted." />
      <BriefSection title="Missing Information" items={brief.missing} onJump={onJump} empty="No missing document was detected. Still check the buyer portal." />
      <BriefSection title="Commercial Risks" items={brief.commercial} onJump={onJump} />
      <BriefSection title="Evaluation criteria" items={brief.evaluation} onJump={onJump} empty="No evaluation weightings were extracted." />
      <section className="card">
        <h3>Confidence and limits</h3>
        <p>{brief.confidence.ocr}</p>
        <ul>
          {brief.confidence.notRead.map((item) => (
            <li key={item}>Not read: {item}</li>
          ))}
          {brief.confidence.portalChecks.map((item) => (
            <li key={item}>{item}</li>
          ))}
          {brief.confidence.assumptions.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>
    </section>
  );
}

function BriefSection({
  title,
  items,
  empty,
  onJump,
}: {
  title: string;
  items: ReturnType<typeof buildDecisionBrief>["mandatory"];
  empty?: string;
  onJump?: (citation: Citation) => void;
}) {
  return (
    <section className="card">
      <h3>{title}</h3>
      {items.length === 0 ? <p className="muted">{empty ?? "None extracted."}</p> : null}
      <ul className="decision-list">
        {items.map((item) => (
          <li key={item.id}>
            <strong>{item.title}</strong>
            {item.status ? ` · ${item.status}` : ""}
            <p>{item.detail}</p>
            <p className="citation">
              {item.evidence === "manual" ? "Requires manual portal check" : "Verified from uploaded documents"}
              {item.citation
                ? ` · ${item.citation.fileName ?? "document"} · page ${item.citation.page ?? "?"} ${item.citation.clause ?? ""}`
                : ""}
            </p>
            {item.citation?.excerpt ? <p className="citation">“{item.citation.excerpt}”</p> : null}
            {item.citation && onJump ? (
              <button type="button" onClick={() => onJump(item.citation!)}>
                Jump to source
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
