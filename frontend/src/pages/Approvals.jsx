import { useEffect, useState } from "react";
import { fmt } from "../format";
import axios from "axios";

const API = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";

function Approvals() {
  const [data, setData] = useState({ projects: [], threshold: 0, is_admin: false });
  const [limit, setLimit] = useState("");
  const [comments, setComments] = useState({});
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);

  const headers = { Authorization: `Bearer ${localStorage.getItem("token")}` };

  function load() {
    axios
      .get(`${API}/approvals`, { headers })
      .then((res) => {
        setData(res.data);
        setLimit(String(res.data.threshold));
      })
      .catch(() => setError("Could not load approvals. Please log in again."))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    load();
  }, []);

  async function act(url, body, okMessage) {
    setError("");
    setMessage("");
    try {
      await axios.post(`${API}${url}`, body, { headers });
      setMessage(okMessage);
      load();
    } catch (err) {
      if (err.response && typeof err.response.data.detail === "string") {
        setError(err.response.data.detail);
      } else {
        setError("Something went wrong. Check the values and try again.");
      }
    }
  }

  function saveLimit() {
    if (limit === "") {
      setError("Enter a number (0 means no Leadership step)");
      return;
    }
    act("/settings/threshold", { threshold: Number(limit) }, "Limit saved");
  }

  if (loading) return <p>Loading...</p>;

  return (
    <div className="approvals-page">
      <h1>Approvals</h1>

      <div className="limit-box">
        <strong>Leadership approval limit</strong>
        <p className="hint">
          Projects with a realized value at or above this limit also need Leadership approval.
          0 means no Leadership step.
        </p>
        {data.is_admin ? (
          <div className="limit-row">
            <input type="number" value={limit} onChange={(e) => setLimit(e.target.value)} />
            <button className="primary-btn" onClick={saveLimit}>Save limit</button>
          </div>
        ) : (
          <p>Current limit: <strong>{data.threshold}</strong> (only an Admin can change it)</p>
        )}
      </div>

      {message && <p className="success">{message}</p>}
      {error && <p className="error">{error}</p>}

      {data.projects.length === 0 && (
        <p>No projects are at the Approval stage yet. Move a project to Approval from its details page.</p>
      )}

      {data.projects.map((p) => (
        <div className="approval-card" key={p.id}>
          <div className="approval-head">
            <div>
              <h3>{p.title}</h3>
              <span className="hint">
                {p.department} · Owner: {p.owner} · Realized value: {fmt(p.realized_value, p.benefit_type)}
              </span>
            </div>
            <span className={`status-badge ${p.approval_status.replace(" ", "-").toLowerCase()}`}>
              {p.approval_status}
            </span>
          </div>

          {p.steps.length > 0 && (
            <ol className="steps-list">
              {p.steps.map((s) => (
                <li key={s.id}>
                  <div className="step-row">
                    <strong>{s.step}</strong>
                    <span className={`status-badge ${s.status.toLowerCase()}`}>{s.status}</span>
                    {s.decided_by && <span className="hint">by {s.decided_by}</span>}
                  </div>
                  {s.comment && <p className="hint">Comment: {s.comment}</p>}
                  {s.can_decide && (
                    <div className="decide-box">
                      <input
                        placeholder="Comment (required to reject)"
                        value={comments[s.id] || ""}
                        onChange={(e) => setComments({ ...comments, [s.id]: e.target.value })}
                      />
                      <button
                        className="approve-btn"
                        onClick={() =>
                          act(`/approvals/${s.id}/decide`, { decision: "Approved", comment: comments[s.id] || "" }, "Approved")
                        }
                      >
                        Approve
                      </button>
                      <button
                        className="reject-btn"
                        onClick={() =>
                          act(`/approvals/${s.id}/decide`, { decision: "Rejected", comment: comments[s.id] || "" }, "Rejected")
                        }
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ol>
          )}

          {p.blocker && <p className="warning">{p.blocker}</p>}

          {p.can_submit && (
            <button
              className="primary-btn"
              onClick={() => act(`/projects/${p.id}/submit`, {}, "Submitted for approval")}
            >
              {p.approval_status === "Rejected" ? "Resubmit for approval" : "Submit for approval"}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

export default Approvals;