import { useEffect, useState } from "react";
import { fmt } from "./format";
import axios from "axios";

const API = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";

function ValueEntries({ kind }) {
  const title = kind === "planned" ? "Planned Value" : "Realized Value";
  const [projects, setProjects] = useState([]);
  const [projectId, setProjectId] = useState("");
  const [entries, setEntries] = useState([]);
  const [total, setTotal] = useState(0);
  const [canEdit, setCanEdit] = useState(false);
  const [month, setMonth] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const headers = { Authorization: `Bearer ${localStorage.getItem("token")}` };

  useEffect(() => {
    axios
      .get(`${API}/projects`, { headers })
      .then((res) => {
        setProjects(res.data);
        if (res.data.length > 0) setProjectId(String(res.data[0].id));
      })
      .catch(() => setError("Could not load projects. Please log in again."))
      .finally(() => setLoading(false));
  }, []);

  function loadEntries(id) {
    axios
      .get(`${API}/projects/${id}/entries/${kind}`, { headers })
      .then((res) => {
        setEntries(res.data.entries);
        setTotal(res.data.total);
        setCanEdit(res.data.can_edit);
      })
      .catch(() => setError("Could not load the values."));
  }

  useEffect(() => {
    if (projectId) {
      setError("");
      setMessage("");
      loadEntries(projectId);
    }
  }, [projectId]);

  const selected = projects.find((p) => String(p.id) === String(projectId));
  const stageBlocked = kind === "realized" && selected && selected.stage !== "Delivery";

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setMessage("");
    if (month === "" || amount === "") {
      setError("Please choose a month and enter an amount");
      return;
    }
    setSaving(true);
    try {
      const res = await axios.post(
        `${API}/projects/${projectId}/entries/${kind}`,
        { month, amount: Number(amount), note },
        { headers }
      );
      setEntries(res.data.entries);
      setTotal(res.data.total);
      setAmount("");
      setNote("");
      setMonth("");
      setMessage("Saved");
    } catch (err) {
      if (err.response && typeof err.response.data.detail === "string") {
        setError(err.response.data.detail);
      } else {
        setError("Could not save. Check the values and try again.");
      }
    }
    setSaving(false);
  }

  if (loading) return <p>Loading...</p>;
  if (projects.length === 0) {
    return (
      <div>
        <h1>{title}</h1>
        <p>No projects yet. Create a project first.</p>
      </div>
    );
  }

  return (
    <div className="value-page">
      <h1>{title}</h1>

      <label>Project</label>
      <select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.title} ({p.stage}, {p.benefit_type === "Intangible" ? "hours" : "₹"})
          </option>
        ))}
      </select>

      {selected && (
        <div className="summary-row">
          <div><span>Stage</span><strong>{selected.stage}</strong></div>
          <div><span>Target value</span><strong>{fmt(selected.target_value, selected.benefit_type)}</strong></div>
          <div><span>Total {kind}</span><strong>{total}</strong></div>
        </div>
      )}

      {stageBlocked && (
        <p className="warning">
          Realized value can only be entered when the project is in the Delivery stage.
          This project is at {selected.stage}.
        </p>
      )}
      {!canEdit && !stageBlocked && (
        <p className="hint">Only the project owner or an Admin can add values.</p>
      )}

      {canEdit && !stageBlocked && (
        <form onSubmit={handleSubmit} className="form-page">
          <label>Month</label>
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />

          <label>Amount ({selected && selected.benefit_type === "Intangible" ? "hours" : "₹"})</label>
          <input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 50000" />

          <label>Note (optional)</label>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Savings from vendor change" />

          <button type="submit" disabled={saving}>
            {saving ? "Saving..." : `Add ${kind} value`}
          </button>
        </form>
      )}

      {message && <p className="success">{message}</p>}
      {error && <p className="error">{error}</p>}

      {entries.length > 0 ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Month</th>
                <th>Amount</th>
                <th>Note</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((r) => (
                <tr key={r.id}>
                  <td>{r.month}</td>
                  <td>{fmt(r.amount, selected && selected.benefit_type)}</td>
                  <td>{r.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="hint">No {kind} values added for this project yet.</p>
      )}
    </div>
  );
}
 
export default ValueEntries;