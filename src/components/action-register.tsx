"use client";

import { buildActionRegister, buildInformationItems, registerPlainText } from "@/lib/handoff-register";
import type { AnalysisReport } from "@/lib/types";

export function ActionRegisterPanel({
  report,
  onCopy,
}: {
  report: AnalysisReport;
  onCopy?: () => void;
}) {
  const rows = buildActionRegister(report);
  const information = buildInformationItems(report);
  return (
    <section className="card action-register" id="register">
      <div className="section-head">
        <h2>Action register</h2>
        {onCopy ? (
          <button className="btn btn-secondary" type="button" onClick={onCopy}>
            Copy as email
          </button>
        ) : null}
      </div>
      <p className="muted">
        One row per requirement or risk, ordered so a manager can assign the work. Suggested owners and internal dates are assignments, not tender conditions.
      </p>
      <p className="cite">Priority 1 blockers, then mandatory returnables by due date, then commercial risks, then later obligations, then optional items.</p>
      <div style={{ overflowX: "auto" }}>
        <table className="matrix">
          <thead>
            <tr>
              <th>ID</th>
              <th>Priority</th>
              <th>Requirement</th>
              <th>Status</th>
              <th>Evidence</th>
              <th>Action</th>
              <th>Owner</th>
              <th>Due</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td data-label="ID">{row.id}</td>
                <td data-label="Priority">{row.priority}</td>
                <td data-label="Requirement">
                  <strong>{row.requirement}</strong>
                  <div className="cite">{row.category}</div>
                </td>
                <td data-label="Status">{row.status}</td>
                <td data-label="Evidence" className="cite">
                  “{row.evidenceQuote}”
                  <div>
                    {row.document} · page {row.page || "?"} · {row.clause || "clause not labelled"}
                  </div>
                  {row.sources.includes(";") ? <div>Sources: {row.sources}</div> : null}
                </td>
                <td data-label="Action">{row.action}</td>
                <td data-label="Owner">{row.owner}</td>
                <td data-label="Due">{row.due}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {information.length ? (
        <details>
          <summary>For information</summary>
          <ul className="icon-list">
            {information.map((item) => (
              <li key={item.id}>
                <span>
                  {item.category}: {item.requirement}. {item.detail}
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <pre className="register-plain" hidden>
        {registerPlainText(report)}
      </pre>
    </section>
  );
}
