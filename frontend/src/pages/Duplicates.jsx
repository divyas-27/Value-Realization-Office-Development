import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import axios from "axios";
import { fmt } from "../format";

const API = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";

function Claim({ side, type, maxAmount }) {
  const width = maxAmount > 0 ? (side.amount / maxAmount) * 100 : 0;
  return (
    <div className="claim-box">
      <Link to={`/projects/${side.id}`}><strong>{side.title}</strong></Link>
      <span className="hint">{side.department} · Owner: {side.owner} · {side.stage}</span>
      <span className="hint">KPI: {side.kpi}</span>
      <div className="bar-row">
        <div className="bar-track">
          <div className="bar-fill blue" style={{ width: `${width}%` }} />
        </div>
        <span className="bar-value wide">{fmt(side.amount, type)}</span>
      </div>
    </div>
  );
}

function Duplicates() {
  const [data, setData] = useState(null);
  const [similarity, setSimilarity] = useState("");
  const [forms, setForms] = useState({});
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);

  const headers = { Authorization: `Bearer ${localStorage.getItem("token")}` };

  function load() {
    axios
      .get(`${API}/overlaps`, { headers })
      .then((res) => {
        setData(res.data);
        setSimilarity(String(res.data.similarity));
      })
      .catch((err) => {
        if (err.response && err.response.status === 403) {
          setError("You do not have access to this page.");
        } else {
          setError("Could not load this page. Please log in again.");
        }
      })
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    load();
  }, []);

  function setForm(id, patch) {
    setForms({ ...forms, [id]: { ...(forms[id] || {}), ...patch } });
  }

  function showError(err, fallback) {
    if (err.response && typeof err.response.data.detail === "string") {
      setError(err.response.data.detail);
    } else {
      setError(fallback);
    }
  }

  async function decide(item) {
    const f = forms[item.id] || {};
    setError("");
    setMessage("");
    if (!f.decision) {
      setError("Choose a decision first");
      return;
    }
    try {
      await axios.post(
        `${API}/overlaps/${item.id}/decide`,
        { decision: f.decision, overlap_amount: Number(f.amount || 0), note: f.note || "" },
        { headers }
      );
      setMessage("Decision saved");
      load();
    } catch (err) {
      showError(err, "Could not save the decision.");
    }
  }

  async function saveSimilarity() {
    setError("");
    setMessage("");
    try {
      await axios.post(`${API}/overlaps/settings`, { similarity: Number(similarity) }, { headers });
      setMessage("Setting saved");
      load();
    } catch (err) {
      showError(err, "Could not save the setting.");
    }
  }

  if (loading) return <p>Checking projects for overlapping claims...</p>;
  if (!data) return <p className="error">{error}</p>;

  const open = data.items.filter((i) => i.status === "Open");
  const done = data.items.filter((i) => i.status !== "Open");

  return (
    <div className="feature-page">
      <h1>Duplicate Benefit Detection</h1>
      <p className="hint">
        The app compares the KPI and the period of every project. When two projects may claim the same
        saving, it flags them here. It never rejects a claim by itself. Finance decides.
      </p>

      <div className="cards-row three">
        <div className="stat-card"><span>Open flags</span><strong>{data.summary.open}</strong></div>
        <div className="stat-card"><span>Reviewed</span><strong>{data.summary.reviewed}</strong></div>
        <div className="stat-card">
          <span>Double counting prevented</span>
          <strong>
            {fmt(data.summary.money_double_counted, "Tangible")}
            {data.summary.hours_double_counted > 0 && ` + ${fmt(data.summary.hours_double_counted, "Intangible")}`}
          </strong>
        </div>
      </div>

      {data.is_admin && (
        <div className="limit-box">
          <strong>How strict is the matching?</strong>
          <p className="hint">
            Two KPIs are flagged when they are at least this similar (30 to 100). Lower the number to
            catch more possible overlaps.
          </p>
          <div className="limit-row">
            <input type="number" value={similarity} onChange={(e) => setSimilarity(e.target.value)} />
            <button className="primary-btn" onClick={saveSimilarity}>Save</button>
          </div>
        </div>
      )}

      {message && <p className="success">{message}</p>}
      {error && <p className="error">{error}</p>}

      <h3 className="section-title">Waiting for review</h3>
      {open.length === 0 && (
        <p className="hint">
          No overlapping claims found. Flags appear when two projects of the same benefit type have
          similar KPIs in the same months.
        </p>
      )}

      {open.map((item) => {
        const f = forms[item.id] || {};
        const together = item.a.amount + item.b.amount;
        const atRisk = Math.min(item.a.amount, item.b.amount);
        const maxAmount = Math.max(item.a.amount, item.b.amount);
        return (
          <div className="approval-card" key={item.id}>
            <div className="approval-head">
              <div>
                <strong>KPI match {item.similarity}%</strong>
                <span className="hint"> · same period: {item.months}</span>
              </div>
              <span className={`status-badge ${item.severity === "High" ? "rejected" : "pending"}`}>
                {item.severity} risk
              </span>
            </div>

            <div className="claims-grid">
              <Claim side={item.a} type={item.benefit_type} maxAmount={maxAmount} />
              <Claim side={item.b} type={item.benefit_type} maxAmount={maxAmount} />
            </div>

            <p className="claim-summary">
              Claims together: <strong>{fmt(together, item.benefit_type)}</strong>. If they are the same
              saving, <strong>{fmt(atRisk, item.benefit_type)}</strong> is counted twice.
            </p>

            {data.can_decide ? (
              <div className="decision-form">
                <select value={f.decision || ""} onChange={(e) => setForm(item.id, { decision: e.target.value })}>
                  <option value="">Choose a decision...</option>
                  <option>Duplicate</option>
                  <option>Partial overlap</option>
                  <option>Separate</option>
                </select>
                {f.decision === "Partial overlap" && (
                  <input
                    type="number"
                    placeholder="Amount counted twice"
                    value={f.amount || ""}
                    onChange={(e) => setForm(item.id, { amount: e.target.value })}
                  />
                )}
                <input
                  placeholder="Evidence you checked (required)"
                  value={f.note || ""}
                  onChange={(e) => setForm(item.id, { note: e.target.value })}
                />
                <button className="primary-btn" onClick={() => decide(item)}>Save decision</button>
              </div>
            ) : (
              <p className="hint">Waiting for Finance to review this flag.</p>
            )}
          </div>
        );
      })}

      {done.length > 0 && (
        <>
          <h3 className="section-title">Reviewed by Finance</h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Projects</th>
                  <th>Decision</th>
                  <th>Counted twice</th>
                  <th>Evidence</th>
                  <th>Reviewed by</th>
                </tr>
              </thead>
              <tbody>
                {done.map((item) => (
                  <tr key={item.id}>
                    <td>{item.a.title} and {item.b.title}</td>
                    <td>
                      <span className={`status-badge ${item.status === "Separate" ? "approved" : "rejected"}`}>
                        {item.status}
                      </span>
                    </td>
                    <td>{fmt(item.overlap_amount, item.benefit_type)}</td>
                    <td className="why-cell">{item.note}</td>
                    <td>{item.reviewed_by} ({item.reviewed_role}) · {item.reviewed_at}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

export default Duplicates;