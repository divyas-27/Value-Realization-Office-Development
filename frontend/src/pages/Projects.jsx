import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import axios from "axios";
import { fmt } from "../format";

const API = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";

function Projects() {
  const [projects, setProjects] = useState([]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState(null);

  const headers = { Authorization: `Bearer ${localStorage.getItem("token")}` };
  const role = localStorage.getItem("role");
  const name = localStorage.getItem("name");

  function load() {
    axios
      .get(`${API}/projects`, { headers })
      .then((res) => setProjects(res.data))
      .catch(() => setError("Could not load projects. Please log in again."))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    load();
  }, []);

  // the server decides in the end; this only decides whether to show the button
  function canDelete(p) {
    return role === "Admin" || (role === "Benefit Owner" && p.owner === name);
  }

  async function remove(p) {
    const ok = window.confirm(
      `Delete "${p.title}"?\n\nThis permanently removes the project and everything that belongs to it: ` +
        "planned and realized values, approvals, history and notes. It cannot be undone."
    );
    if (!ok) return;
    setError("");
    setMessage("");
    setDeletingId(p.id);
    try {
      const res = await axios.delete(`${API}/projects/${p.id}`, { headers });
      setMessage(res.data.message);
      load();
    } catch (err) {
      if (err.response && typeof err.response.data.detail === "string") {
        setError(err.response.data.detail);
      } else {
        setError("Could not delete the project.");
      }
    }
    setDeletingId(null);
  }

  const showActions = projects.some(canDelete);

  return (
    <div>
      <h1>Projects</h1>
      {loading && <p>Loading...</p>}
      {message && <p className="success">{message}</p>}
      {error && <p className="error">{error}</p>}
      {!loading && !error && projects.length === 0 && (
        <p>No projects yet. Click New Project to add one.</p>
      )}
      {projects.length > 0 && (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Title</th>
                <th>Type</th>
                <th>Department</th>
                <th>Owner</th>
                <th>KPI</th>
                <th>Baseline</th>
                <th>Target</th>
                <th>Realized</th>
                <th>Target date</th>
                <th>Stage</th>
                {showActions && <th></th>}
              </tr>
            </thead>
            <tbody>
              {projects.map((p) => (
                <tr key={p.id}>
                  <td><Link to={`/projects/${p.id}`}>{p.title}</Link></td>
                  <td>{p.benefit_type === "Intangible" ? "Time saved" : "Money"}</td>
                  <td>{p.department}</td>
                  <td>{p.owner}</td>
                  <td>{p.kpi}</td>
                  <td>{fmt(p.baseline_value, p.benefit_type)}</td>
                  <td>{fmt(p.target_value, p.benefit_type)}</td>
                  <td>{fmt(p.realized_value, p.benefit_type)}</td>
                  <td>{p.target_date}</td>
                  <td><span className="stage-badge">{p.stage}</span></td>
                  {showActions && (
                    <td>
                      {canDelete(p) && (
                        <button
                          className="reject-btn small-btn"
                          onClick={() => remove(p)}
                          disabled={deletingId === p.id}
                        >
                          {deletingId === p.id ? "Deleting..." : "Delete"}
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default Projects;