import { useEffect, useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import axios from "axios";
import { fmt } from "../format";
import ReceiptButton from "../components/ReceiptButton";

const API = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";

function ProjectDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [project, setProject] = useState(null);
  const [history, setHistory] = useState([]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const headers = { Authorization: `Bearer ${localStorage.getItem("token")}` };

  function loadHistory() {
    axios
      .get(`${API}/projects/${id}/history`, { headers })
      .then((res) => setHistory(res.data))
      .catch(() => {});
  }

  useEffect(() => {
    axios
      .get(`${API}/projects/${id}`, { headers })
      .then((res) => setProject(res.data))
      .catch((err) => {
        if (err.response && err.response.status === 404) {
          setError("Project not found.");
        } else {
          setError("Could not load the project. Please log in again.");
        }
      })
      .finally(() => setLoading(false));
    loadHistory();
  }, [id]);

  async function moveNext() {
    setError("");
    setMessage("");
    setSaving(true);
    try {
      const res = await axios.post(`${API}/projects/${id}/advance`, {}, { headers });
      setProject(res.data);
      const s = res.data.stage;
      if (s === "Planning") {
        navigate(`/planned-value?project=${id}`);
      } else if (s === "Delivery") {
        navigate(`/realized-value?project=${id}`);
      } else if (s === "Approval") {
        navigate("/approvals");
      } else {
        setMessage(`Stage changed to ${s}`);
        loadHistory();
      }
    } catch (err) {
      if (err.response && typeof err.response.data.detail === "string") {
        setError(err.response.data.detail);
      } else {
        setError("Could not change the stage.");
      }
    }
    setSaving(false);
  }

  if (loading) return <p>Loading...</p>;
  if (!project) {
    return (
      <div>
        <p className="error">{error}</p>
        <Link to="/projects">Back to projects</Link>
      </div>
    );
  }

  const currentIndex = project.stages.indexOf(project.stage);
  const isLast = currentIndex === project.stages.length - 1;

  let nextText = "";
  let nextLink = null;
  if (project.stage === "Idea") {
    nextText = "Next step: move the project to Planning.";
  } else if (project.stage === "Planning") {
    nextText = "Next step: add the planned value, then move the project to Execution.";
    nextLink = { to: `/planned-value?project=${id}`, label: "Add planned value →", needsEdit: true };
  } else if (project.stage === "Execution") {
    nextText = "Next step: when the work is done, move the project to Delivery.";
  } else if (project.stage === "Delivery") {
    nextText = "Next step: record the realized value, then move the project to Approval.";
    nextLink = { to: `/realized-value?project=${id}`, label: "Record realized value →", needsEdit: true };
  } else {
    nextText = "Next step: submit the project for approval.";
    nextLink = { to: "/approvals", label: "Go to approvals →", needsEdit: false };
  }

  return (
    <div>
      <Link to="/projects">← Back to projects</Link>
      <h1>{project.title}</h1>

      <div className="stage-tracker">
        {project.stages.map((s, i) => (
          <div
            key={s}
            className={
              "stage-step " + (i < currentIndex ? "done" : i === currentIndex ? "current" : "")
            }
          >
            {s}
          </div>
        ))}
      </div>

      <div className="next-box">
        <p><strong>{nextText}</strong></p>
        {nextLink && (project.can_edit || !nextLink.needsEdit) && (
          <Link className="next-btn" to={nextLink.to}>{nextLink.label}</Link>
        )}
      </div>

      <div className="details-grid">
        <div><span>Department</span><strong>{project.department}</strong></div>
        <div><span>Owner</span><strong>{project.owner}</strong></div>
        <div><span>KPI</span><strong>{project.kpi}</strong></div>
        <div><span>Target date</span><strong>{project.target_date}</strong></div>
        <div><span>Baseline value</span><strong>{fmt(project.baseline_value, project.benefit_type)}</strong></div>
        <div><span>Target value</span><strong>{fmt(project.target_value, project.benefit_type)}</strong></div>
        <div><span>Realized value</span><strong>{fmt(project.realized_value, project.benefit_type)}</strong></div>
        <div><span>Current stage</span><strong>{project.stage}</strong></div>
      </div>

      {message && <p className="success">{message}</p>}
      {error && <p className="error">{error}</p>}

      {project.can_edit && !isLast && (
        <button className="primary-btn" onClick={moveNext} disabled={saving}>
          {saving ? "Saving..." : `Move to ${project.stages[currentIndex + 1]}`}
        </button>
      )}
      {!project.can_edit && (
        <p className="hint">Only the project owner or an Admin can change the stage.</p>
      )}
      <ReceiptButton projectId={id} />
      <div className="history-panel">
        <h3>Stage history</h3>
        {history.length === 0 && <p className="hint">No history recorded for this project.</p>}
        <ul className="timeline">
          {history.map((h) => (
            <li key={h.id}>
              <strong>{h.from_stage ? `${h.from_stage} → ${h.to_stage}` : `Created at ${h.to_stage}`}</strong>
              <span>{h.changed_by} ({h.role}) · {h.changed_at}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default ProjectDetails;