import { useEffect, useState } from "react";
import axios from "axios";

const API = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";
const DEPARTMENTS = ["Finance", "IT", "HR", "Operations", "Sales", "Marketing"];
const STATUS_BADGE = {
  "On track": "approved",
  "Needs attention": "pending",
  "Low adoption": "rejected",
  "No data yet": "",
};
const BAR_COLOR = { "On track": "green", "Needs attention": "amber", "Low adoption": "red", "No data yet": "faded" };

function thisMonth() {
  return new Date().toISOString().slice(0, 7);
}

function Adoption() {
  const [overview, setOverview] = useState(null);
  const [projectId, setProjectId] = useState("");
  const [detail, setDetail] = useState(null);
  const [thresholdForm, setThresholdForm] = useState({ adoption: "60", training: "70", feedback: "3", frequency: "2" });
  const [groupForm, setGroupForm] = useState({ department: "Finance", eligible: "" });
  const [readingForm, setReadingForm] = useState({
    department: "", period: thisMonth(), eligible: "", active: "", trained: "", uses: "", score: "", responses: "",
  });
  const [actionForm, setActionForm] = useState({ department: "", type: "Training", description: "", assigned: "", due: "" });
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);

  const headers = { Authorization: `Bearer ${localStorage.getItem("token")}` };

  function showError(err, fallback) {
    if (err.response && typeof err.response.data.detail === "string") {
      setError(err.response.data.detail);
    } else {
      setError(fallback);
    }
  }

  function loadOverview() {
    axios
      .get(`${API}/adoption/overview`, { headers })
      .then((res) => {
        setOverview(res.data);
        setThresholdForm({
          adoption: String(res.data.thresholds.adoption),
          training: String(res.data.thresholds.training),
          feedback: String(res.data.thresholds.feedback),
          frequency: String(res.data.thresholds.frequency),
        });
        if (projectId === "" && res.data.projects.length > 0) {
          setProjectId(String(res.data.projects[0].id));
        }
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

  function loadDetail(id) {
    if (!id) return;
    axios
      .get(`${API}/adoption/projects/${id}`, { headers })
      .then((res) => {
        setDetail(res.data);
        const first = res.data.groups.length > 0 ? res.data.groups[0] : null;
        if (first) {
          setReadingForm((f) =>
            f.department ? f : { ...f, department: first.department, eligible: String(first.planned_eligible) }
          );
          setActionForm((f) => (f.department ? f : { ...f, department: first.department }));
        }
      })
      .catch(() => setError("Could not load this project."));
  }

  useEffect(() => {
    loadOverview();
  }, []);

  useEffect(() => {
    setDetail(null);
    setReadingForm((f) => ({ ...f, department: "", eligible: "" }));
    setActionForm((f) => ({ ...f, department: "" }));
    loadDetail(projectId);
  }, [projectId]);

  async function send(url, body, okMessage) {
    setError("");
    setMessage("");
    try {
      await axios.post(`${API}${url}`, body, { headers });
      setMessage(okMessage);
      loadDetail(projectId);
      loadOverview();
      return true;
    } catch (err) {
      showError(err, "Could not save. Check the values.");
      return false;
    }
  }

  function saveThresholds() {
    send(
      "/adoption/settings",
      {
        adoption: Number(thresholdForm.adoption),
        training: Number(thresholdForm.training),
        feedback: Number(thresholdForm.feedback),
        frequency: Number(thresholdForm.frequency),
      },
      "Company thresholds saved"
    );
  }

  async function saveGroup() {
    const ok = await send(
      `/adoption/projects/${projectId}/groups`,
      { department: groupForm.department, eligible_users: Number(groupForm.eligible || 0) },
      `${groupForm.department} added to the plan`
    );
    if (ok) setGroupForm({ ...groupForm, eligible: "" });
  }

  function chooseReadingDepartment(name) {
    const g = detail.groups.find((x) => x.department === name);
    setReadingForm({ ...readingForm, department: name, eligible: g ? String(g.planned_eligible) : "" });
  }

  function startReading(g) {
    setReadingForm({
      department: g.department, period: thisMonth(), eligible: String(g.planned_eligible),
      active: "", trained: "", uses: "", score: "", responses: "",
    });
    setMessage(`Fill in the reading form below for ${g.department}`);
  }

  async function saveReading() {
    const f = readingForm;
    const ok = await send(
      `/adoption/projects/${projectId}/readings`,
      {
        department: f.department,
        period: f.period,
        eligible_users: Number(f.eligible || 0),
        active_users: Number(f.active || 0),
        trained_users: Number(f.trained || 0),
        avg_weekly_uses: Number(f.uses || 0),
        feedback_score: f.score === "" ? null : Number(f.score),
        feedback_responses: Number(f.responses || 0),
      },
      `Reading saved for ${f.department}, ${f.period}`
    );
    if (ok) setReadingForm({ ...f, active: "", trained: "", uses: "", score: "", responses: "" });
  }

  function planSupport(g) {
    const s = g.suggestions.length > 0 ? g.suggestions[0] : null;
    setActionForm({
      department: g.department,
      type: s ? s.type : "Training",
      description: s ? s.text : "",
      assigned: "",
      due: "",
    });
    setMessage(`Finish the support action form below for ${g.department}`);
  }

  async function saveAction() {
    const f = actionForm;
    const ok = await send(
      `/adoption/projects/${projectId}/actions`,
      {
        department: f.department,
        action_type: f.type,
        description: f.description,
        assigned_to: f.assigned,
        due_date: f.due === "" ? null : f.due,
      },
      "Support action added"
    );
    if (ok) setActionForm({ ...f, description: "", assigned: "", due: "" });
  }

  function setActionStatus(id, status) {
    send(`/adoption/actions/${id}/status`, { status, note: "" }, `Marked ${status}`);
  }

  if (loading) return <p>Loading...</p>;
  if (!overview) return <p className="error">{error}</p>;

  const thr = overview.thresholds;
  const groups = detail ? detail.groups : [];
  const periods = Array.from(new Set(groups.flatMap((g) => g.history.map((h) => h.period)))).sort();
  const openActions = detail ? detail.actions.filter((a) => a.status !== "Done").length : 0;

  return (
    <div className="feature-page wide-page">
      <h1>Employee Adoption Intelligence</h1>
      <div className="next-box">
        <p>
          <strong>Department-level only.</strong> This page shows whether teams are using a new system or
          process, and where they need support. It never records or shows individual employees, and it is
          not meant to rank or punish anyone.
        </p>
      </div>

      {overview.is_admin && (
        <div className="limit-box">
          <strong>Company thresholds</strong>
          <p className="hint">
            A department is flagged when it falls below these numbers. Low adoption means fewer active
            users than the adoption threshold. The others mark a department as needing attention.
          </p>
          <div className="weights-grid">
            <div>
              <label className="field-label">Adoption (% active)</label>
              <input type="number" value={thresholdForm.adoption} onChange={(e) => setThresholdForm({ ...thresholdForm, adoption: e.target.value })} />
            </div>
            <div>
              <label className="field-label">Training completed (%)</label>
              <input type="number" value={thresholdForm.training} onChange={(e) => setThresholdForm({ ...thresholdForm, training: e.target.value })} />
            </div>
            <div>
              <label className="field-label">Feedback score (1 to 5)</label>
              <input type="number" value={thresholdForm.feedback} onChange={(e) => setThresholdForm({ ...thresholdForm, feedback: e.target.value })} />
            </div>
            <div>
              <label className="field-label">Uses per week</label>
              <input type="number" value={thresholdForm.frequency} onChange={(e) => setThresholdForm({ ...thresholdForm, frequency: e.target.value })} />
            </div>
          </div>
          <button className="primary-btn" onClick={saveThresholds}>Save thresholds</button>
        </div>
      )}

      {message && <p className="success">{message}</p>}
      {error && <p className="error">{error}</p>}

      <h3 className="section-title">Adoption across projects</h3>
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Project</th>
              <th>Stage</th>
              <th>Adoption</th>
              <th>Departments needing support</th>
              <th>Benefit achieved</th>
              <th>Open support actions</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {overview.projects.map((p) => (
              <tr key={p.id}>
                <td><strong>{p.title}</strong></td>
                <td><span className="stage-badge">{p.stage}</span></td>
                <td>
                  {p.overall === null ? (
                    <span className="hint">No readings yet</span>
                  ) : (
                    <>
                      <div className="mini-track">
                        <div className="mini-fill" style={{ width: `${Math.min(p.overall, 100)}%` }} />
                      </div>
                      {p.overall}%
                    </>
                  )}
                </td>
                <td>{p.with_data > 0 ? `${p.needing_support} of ${p.with_data}` : "-"}</td>
                <td>{p.benefit_achievement === null ? "-" : `${p.benefit_achievement}%`}</td>
                <td>{p.open_actions}</td>
                <td>
                  <button className="secondary-btn small-btn" onClick={() => setProjectId(String(p.id))}>Open</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">Projects with the lowest adoption are listed first.</p>

      <h3 className="section-title">Project details</h3>
      <select className="wide-select" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
        {overview.projects.map((p) => (
          <option key={p.id} value={p.id}>{p.title} ({p.stage})</option>
        ))}
      </select>

      {detail && (
        <>
          <div className="cards-row four">
            <div className="stat-card">
              <span>Overall adoption</span>
              <strong>{detail.summary.adoption === null ? "-" : `${detail.summary.adoption}%`}</strong>
              <span>{detail.summary.active} of {detail.summary.eligible} eligible users</span>
            </div>
            <div className="stat-card">
              <span>Departments needing support</span>
              <strong>{detail.summary.needing_support} of {detail.summary.with_data}</strong>
            </div>
            <div className="stat-card">
              <span>Benefit achieved so far</span>
              <strong>{detail.benefit_achievement === null ? "-" : `${detail.benefit_achievement}%`}</strong>
            </div>
            <div className="stat-card">
              <span>Open support actions</span>
              <strong>{openActions}</strong>
            </div>
          </div>

          {detail.summary.adoption !== null && detail.summary.adoption < thr.adoption && (
            <div className="warning-box">
              <strong>Adoption is below the company threshold of {thr.adoption}%.</strong> The expected benefit
              of this project may not be realised until more employees use the system.
            </div>
          )}

          <div className="panel">
            <h3>Step 3: Analyse, adoption by department</h3>
            <p className="hint">Latest month of each department. The vertical line is the company threshold ({thr.adoption}%).</p>
            {groups.length === 0 && <p className="hint">No departments in the plan yet.</p>}
            {groups.map((g) => (
              <div className="bar-row" key={g.department}>
                <span className="bar-label wide">{g.department}</span>
                <div className="bar-track marked">
                  <div className={`bar-fill ${BAR_COLOR[g.status]}`} style={{ width: `${g.has_data ? g.adoption : 0}%` }} />
                  <div className="threshold-mark" style={{ left: `${thr.adoption}%` }} />
                </div>
                <span className="bar-value wide">{g.has_data ? `${g.adoption}%` : "No data"}</span>
              </div>
            ))}
          </div>

          {groups.length > 0 && (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Department</th>
                    <th>Month</th>
                    <th>Active / eligible</th>
                    <th>Adoption</th>
                    <th>Trend</th>
                    <th>Trained</th>
                    <th>Uses per week</th>
                    <th>Feedback</th>
                    <th>Status</th>
                    <th>Why and suggested support</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {groups.map((g) => (
                    <tr key={g.department}>
                      <td><strong>{g.department}</strong></td>
                      <td>{g.has_data ? g.period : "-"}</td>
                      <td>{g.has_data ? `${g.active} / ${g.eligible}` : `- / ${g.planned_eligible}`}</td>
                      <td>{g.has_data ? `${g.adoption}%` : "-"}</td>
                      <td>
                        {g.trend === "New" || g.change === null ? "-" : `${g.trend} (${g.change > 0 ? "+" : ""}${g.change})`}
                        {g.falling && <span className="declining-tag">Falling</span>}
                      </td>
                      <td>{g.has_data ? `${g.training}%` : "-"}</td>
                      <td>{g.has_data ? g.frequency : "-"}</td>
                      <td>{g.feedback === null ? "-" : `${g.feedback}/5 (${g.responses})`}</td>
                      <td>
                        <span className={`status-badge ${STATUS_BADGE[g.status]}`}>{g.status}</span>
                      </td>
                      <td className="why-cell">
                        {g.reasons.length > 0 && (
                          <ul className="reason-list">
                            {g.reasons.map((r) => (
                              <li key={r}>{r}</li>
                            ))}
                          </ul>
                        )}
                        {g.suggestions.length > 0 && (
                          <p className="suggest">
                            Suggested: {g.suggestions.map((s) => `${s.type}: ${s.text}`).join(". ")}.
                          </p>
                        )}
                      </td>
                      <td className="action-cell">
                        {detail.can_edit && (
                          <button className="secondary-btn small-btn" onClick={() => startReading(g)}>Add reading</button>
                        )}
                        {detail.can_act && g.suggestions.length > 0 && (
                          <button className="primary-btn small-btn" onClick={() => planSupport(g)}>Plan support</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {periods.length > 1 && (
            <>
              <h3 className="section-title">Adoption over time (%)</h3>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Department</th>
                      {periods.map((p) => (
                        <th key={p}>{p}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {groups.map((g) => (
                      <tr key={g.department}>
                        <td>{g.department}</td>
                        {periods.map((p) => {
                          const h = g.history.find((x) => x.period === p);
                          return (
                            <td key={p} className={h ? (h.adoption < thr.adoption ? "cell-low" : "cell-ok") : ""}>
                              {h ? `${h.adoption}%` : "-"}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {detail.can_edit && (
            <>
              <div className="panel">
                <h3>Step 1: Plan, choose the departments and their eligible users</h3>
                <div className="decision-form">
                  <select value={groupForm.department} onChange={(e) => setGroupForm({ ...groupForm, department: e.target.value })}>
                    {DEPARTMENTS.map((d) => (
                      <option key={d}>{d}</option>
                    ))}
                  </select>
                  <input
                    type="number"
                    placeholder="Eligible users in this department"
                    value={groupForm.eligible}
                    onChange={(e) => setGroupForm({ ...groupForm, eligible: e.target.value })}
                  />
                  <button className="primary-btn" onClick={saveGroup}>Add or update department</button>
                </div>
              </div>

              <div className="panel">
                <h3>Step 2: Collect, add this month's department numbers</h3>
                {groups.length === 0 ? (
                  <p className="hint">Add a department to the plan first.</p>
                ) : (
                  <>
                    <div className="sim-grid">
                      <div>
                        <label className="field-label">Department</label>
                        <select value={readingForm.department} onChange={(e) => chooseReadingDepartment(e.target.value)}>
                          {groups.map((g) => (
                            <option key={g.department}>{g.department}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="field-label">Month</label>
                        <input type="month" value={readingForm.period} onChange={(e) => setReadingForm({ ...readingForm, period: e.target.value })} />
                      </div>
                      <div>
                        <label className="field-label">Eligible users</label>
                        <input type="number" value={readingForm.eligible} onChange={(e) => setReadingForm({ ...readingForm, eligible: e.target.value })} />
                      </div>
                      <div>
                        <label className="field-label">Active users this month</label>
                        <input type="number" value={readingForm.active} onChange={(e) => setReadingForm({ ...readingForm, active: e.target.value })} />
                      </div>
                      <div>
                        <label className="field-label">Users who completed training</label>
                        <input type="number" value={readingForm.trained} onChange={(e) => setReadingForm({ ...readingForm, trained: e.target.value })} />
                      </div>
                      <div>
                        <label className="field-label">Average uses per week, per active user</label>
                        <input type="number" value={readingForm.uses} onChange={(e) => setReadingForm({ ...readingForm, uses: e.target.value })} />
                      </div>
                      <div>
                        <label className="field-label">Average feedback score, 1 to 5 (optional)</label>
                        <input type="number" value={readingForm.score} onChange={(e) => setReadingForm({ ...readingForm, score: e.target.value })} />
                      </div>
                      <div>
                        <label className="field-label">People who gave feedback</label>
                        <input type="number" value={readingForm.responses} onChange={(e) => setReadingForm({ ...readingForm, responses: e.target.value })} />
                      </div>
                    </div>
                    <p className="hint">Use only approved data sources (for example a usage report). Enter totals and averages for the department, never names.</p>
                    <button className="primary-btn" onClick={saveReading}>Save reading</button>
                  </>
                )}
              </div>
            </>
          )}

          <h3 className="section-title">Step 4: Act, support actions</h3>
          {detail.actions.length === 0 && <p className="hint">No support actions yet.</p>}
          {detail.actions.length > 0 && (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Department</th>
                    <th>Type</th>
                    <th>Action</th>
                    <th>Assigned to</th>
                    <th>Due</th>
                    <th>Status</th>
                    <th>Created</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {detail.actions.map((a) => (
                    <tr key={a.id}>
                      <td>{a.department}</td>
                      <td>{a.action_type}</td>
                      <td className="why-cell">{a.description}</td>
                      <td>{a.assigned_to || "-"}</td>
                      <td>{a.due_date || "-"}</td>
                      <td>
                        <span className={`status-badge ${a.status === "Done" ? "approved" : "pending"}`}>{a.status}</span>
                        {a.closed_at && <span className="hint"> {a.closed_at}</span>}
                      </td>
                      <td>{a.created_by} · {a.created_at}</td>
                      <td className="action-cell">
                        {detail.can_act && a.status === "Open" && (
                          <button className="secondary-btn small-btn" onClick={() => setActionStatus(a.id, "In progress")}>Start</button>
                        )}
                        {detail.can_act && a.status !== "Done" && (
                          <button className="primary-btn small-btn" onClick={() => setActionStatus(a.id, "Done")}>Mark done</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {detail.can_act && groups.length > 0 && (
            <div className="panel">
              <h3>Plan a support action</h3>
              <div className="sim-grid">
                <div>
                  <label className="field-label">Department</label>
                  <select value={actionForm.department} onChange={(e) => setActionForm({ ...actionForm, department: e.target.value })}>
                    {groups.map((g) => (
                      <option key={g.department}>{g.department}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="field-label">Type of support</label>
                  <select value={actionForm.type} onChange={(e) => setActionForm({ ...actionForm, type: e.target.value })}>
                    {detail.action_types.map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="field-label">What will be done</label>
                  <input value={actionForm.description} onChange={(e) => setActionForm({ ...actionForm, description: e.target.value })} />
                </div>
                <div>
                  <label className="field-label">Assigned to</label>
                  <input value={actionForm.assigned} onChange={(e) => setActionForm({ ...actionForm, assigned: e.target.value })} />
                </div>
                <div>
                  <label className="field-label">Due date</label>
                  <input type="date" value={actionForm.due} onChange={(e) => setActionForm({ ...actionForm, due: e.target.value })} />
                </div>
              </div>
              <button className="primary-btn" onClick={saveAction}>Add support action</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default Adoption;