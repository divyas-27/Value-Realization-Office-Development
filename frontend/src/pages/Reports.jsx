import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import axios from "axios";
import { fmt } from "../format";

const API = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";

function Reports() {
  const [data, setData] = useState(null);
  const [stage, setStage] = useState("");
  const [department, setDepartment] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    axios
      .get(`${API}/reports`, {
        params: { stage, department },
        headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
      })
      .then((res) => {
        setData(res.data);
        setError("");
      })
      .catch(() => setError("Could not load the report. Please log in again."))
      .finally(() => setLoading(false));
  }, [stage, department]);

  function exportCsv() {
    const head = [
      "Title", "Department", "Owner", "KPI", "Benefit type", "Stage", "Baseline",
      "Target", "Planned", "Realized", "Achievement %", "Approval status", "Target date",
    ];
    const lines = data.rows.map((r) =>
      [
        r.title, r.department, r.owner, r.kpi, r.benefit_type, r.stage,
        r.baseline_value, r.target_value, r.planned_value, r.realized_value,
        r.achievement, r.approval_status, r.target_date,
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(",")
    );
    const csv = "\uFEFF" + [head.join(","), ...lines].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "vro-report.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  if (loading && !data) return <p>Loading...</p>;
  if (error && !data) return <p className="error">{error}</p>;

  return (
    <div className="reports-page">
      <h1>Reports</h1>
      <p className="print-only">
        Generated on {new Date().toLocaleDateString()} · Stage: {stage || "All"} · Department: {department || "All"}
      </p>

      <div className="filter-row no-print">
        <div>
          <label>Stage</label>
          <select value={stage} onChange={(e) => setStage(e.target.value)}>
            <option value="">All stages</option>
            {data.stages.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
        <div>
          <label>Department</label>
          <select value={department} onChange={(e) => setDepartment(e.target.value)}>
            <option value="">All departments</option>
            {data.departments.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </div>
        <button className="primary-btn" onClick={exportCsv} disabled={data.rows.length === 0}>
          Export CSV
        </button>
        <button className="secondary-btn" onClick={() => window.print()}>
          Print / Save as PDF
        </button>
      </div>

      {error && <p className="error">{error}</p>}

      <div className="cards-row three">
        <div className="stat-card"><span>Money: target</span><strong>{fmt(data.totals.money.target, "Tangible")}</strong></div>
        <div className="stat-card"><span>Money: planned</span><strong>{fmt(data.totals.money.planned, "Tangible")}</strong></div>
        <div className="stat-card"><span>Money: realized</span><strong>{fmt(data.totals.money.realized, "Tangible")}</strong></div>
      </div>
      <div className="cards-row three">
        <div className="stat-card"><span>Time saved: target</span><strong>{fmt(data.totals.time.target, "Intangible")}</strong></div>
        <div className="stat-card"><span>Time saved: planned</span><strong>{fmt(data.totals.time.planned, "Intangible")}</strong></div>
        <div className="stat-card"><span>Time saved: realized</span><strong>{fmt(data.totals.time.realized, "Intangible")}</strong></div>
      </div>

      {data.rows.length === 0 ? (
        <p className="hint">No projects match these filters.</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Title</th>
                <th>Type</th>
                <th>Department</th>
                <th>Owner</th>
                <th>Stage</th>
                <th>Target</th>
                <th>Planned</th>
                <th>Realized</th>
                <th>Achievement</th>
                <th>Approval</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.id}>
                  <td><Link to={`/projects/${r.id}`}>{r.title}</Link></td>
                  <td>{r.benefit_type === "Intangible" ? "Time saved" : "Money"}</td>
                  <td>{r.department}</td>
                  <td>{r.owner}</td>
                  <td><span className="stage-badge">{r.stage}</span></td>
                  <td>{fmt(r.target_value, r.benefit_type)}</td>
                  <td>{fmt(r.planned_value, r.benefit_type)}</td>
                  <td>{fmt(r.realized_value, r.benefit_type)}</td>
                  <td>
                    <div className="mini-track">
                      <div className="mini-fill" style={{ width: `${Math.min(r.achievement, 100)}%` }} />
                    </div>
                    {r.achievement}%
                  </td>
                  <td>
                    <span className={`status-badge ${r.approval_status.replace(" ", "-").toLowerCase()}`}>
                      {r.approval_status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default Reports;