import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import axios from "axios";
import { fmt } from "../format";

const API = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";
const RISKS = ["Low", "Medium", "High"];
const SCORES = ["1", "2", "3", "4", "5"];
const QUARTERS = ["1", "2", "3", "4"];

function Priorities() {
  const [scope, setScope] = useState("all");
  const [year, setYear] = useState("");
  const [quarter, setQuarter] = useState("0");
  const [data, setData] = useState(null);
  const [settings, setSettings] = useState({ q1: "0", q2: "0", q3: "0", q4: "0", wb: "40", wr: "20", ws: "25", wd: "15" });
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ investment: "", benefit: "", risk: "Medium", strategic: "3", readiness: "3", year: "", quarter: "1" });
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

  function load() {
    const params = { scope, quarter: Number(quarter) };
    if (year !== "") params.year = Number(year);
    axios
      .get(`${API}/priorities`, { headers, params })
      .then((res) => {
        setData(res.data);
        setSettings({
          q1: String(res.data.budgets["1"]),
          q2: String(res.data.budgets["2"]),
          q3: String(res.data.budgets["3"]),
          q4: String(res.data.budgets["4"]),
          wb: String(res.data.weights.benefit),
          wr: String(res.data.weights.risk),
          ws: String(res.data.weights.strategic),
          wd: String(res.data.weights.readiness),
        });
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
  }, [scope, year, quarter]);

  function openEdit(project) {
    setError("");
    setMessage("");
    setEditing(project);
    setForm({
      investment: project.investment !== undefined ? String(project.investment) : "",
      benefit: project.annual_benefit !== undefined ? String(project.annual_benefit) : "",
      risk: project.risk || "Medium",
      strategic: project.strategic !== undefined ? String(project.strategic) : "3",
      readiness: project.readiness !== undefined ? String(project.readiness) : "3",
      year: project.year !== undefined ? String(project.year) : String(data.year),
      quarter: project.quarter !== undefined ? String(project.quarter) : quarter !== "0" ? quarter : "1",
    });
  }

  async function saveInputs() {
    setError("");
    setMessage("");
    if (form.investment === "" || form.benefit === "") {
      setError("Please fill the investment and the expected yearly benefit");
      return;
    }
    try {
      await axios.post(
        `${API}/priorities/${editing.id}/inputs`,
        {
          investment_requested: Number(form.investment),
          expected_annual_benefit: Number(form.benefit),
          risk_level: form.risk,
          strategic_score: Number(form.strategic),
          readiness_score: Number(form.readiness),
          fiscal_year: Number(form.year),
          start_quarter: Number(form.quarter),
        },
        { headers }
      );
      setMessage(`Inputs saved for ${editing.title}: planned in ${form.year}, Q${form.quarter}`);
      setEditing(null);
      load();
    } catch (err) {
      showError(err, "Could not save the inputs. Check the values.");
    }
  }

  async function saveSettings() {
    setError("");
    setMessage("");
    try {
      await axios.post(
        `${API}/priorities/settings`,
        {
          year: data.year,
          q1: Number(settings.q1 || 0),
          q2: Number(settings.q2 || 0),
          q3: Number(settings.q3 || 0),
          q4: Number(settings.q4 || 0),
          w_benefit: Number(settings.wb || 0),
          w_risk: Number(settings.wr || 0),
          w_strategic: Number(settings.ws || 0),
          w_readiness: Number(settings.wd || 0),
        },
        { headers }
      );
      setMessage(`Budget for ${data.year} and the weights are saved`);
      load();
    } catch (err) {
      showError(err, "Could not save the settings.");
    }
  }

  if (loading) return <p>Loading...</p>;
  if (!data) return <p className="error">{error}</p>;

  const q = Number(quarter);
  const view = q === 0 ? data.summary : data.quarters[q - 1];
  const viewName = q === 0 ? `Full year ${data.year}` : `Q${q} ${data.year}`;
  const weightTotal =
    Number(settings.wb || 0) + Number(settings.wr || 0) + Number(settings.ws || 0) + Number(settings.wd || 0);
  const yearBudget = Number(settings.q1 || 0) + Number(settings.q2 || 0) + Number(settings.q3 || 0) + Number(settings.q4 || 0);
  const chartMax = Math.max(1, ...data.ranked.map((r) => Math.max(r.investment, r.annual_benefit)));
  const quarterMax = Math.max(1, ...data.quarters.map((x) => Math.max(x.budget, x.requested)));
  const yearOptions = Array.from(new Set([...data.years, data.year, data.year + 1])).sort();

  return (
      <div className="feature-page wide-page priority-page">
      <h1>Smart Portfolio Investment Prioritization</h1>
      <p className="hint">
        Which projects should get the investment first? Each project is planned for a year and a quarter,
        and scored on return, risk, strategic importance and readiness. Every quarter has its own budget.
        The list supports the decision. It does not approve any investment.
      </p>

      <div className="controls-row">
        <div>
          <label className="field-label">Year</label>
          <select value={year === "" ? String(data.year) : year} onChange={(e) => setYear(e.target.value)}>
            {yearOptions.map((y) => (
              <option key={y} value={String(y)}>{y}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="field-label">Projects to rank</label>
          <select value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="all">All projects</option>
            <option value="candidates">Only projects in Idea and Planning</option>
          </select>
        </div>
      </div>

      <div className="quarter-tabs">
        <button className={quarter === "0" ? "tab-btn active" : "tab-btn"} onClick={() => setQuarter("0")}>Full year</button>
        {QUARTERS.map((n) => (
          <button key={n} className={quarter === n ? "tab-btn active" : "tab-btn"} onClick={() => setQuarter(n)}>
            Q{n}
          </button>
        ))}
      </div>

      <div className="limit-box">
        <strong>Budget for {data.year} and scoring weights</strong>
        {data.is_admin ? (
          <>
            <div className="weights-grid">
              <div>
                <label className="field-label">Q1 budget (₹)</label>
                <input type="number" value={settings.q1} onChange={(e) => setSettings({ ...settings, q1: e.target.value })} />
              </div>
              <div>
                <label className="field-label">Q2 budget (₹)</label>
                <input type="number" value={settings.q2} onChange={(e) => setSettings({ ...settings, q2: e.target.value })} />
              </div>
              <div>
                <label className="field-label">Q3 budget (₹)</label>
                <input type="number" value={settings.q3} onChange={(e) => setSettings({ ...settings, q3: e.target.value })} />
              </div>
              <div>
                <label className="field-label">Q4 budget (₹)</label>
                <input type="number" value={settings.q4} onChange={(e) => setSettings({ ...settings, q4: e.target.value })} />
              </div>
              <div>
                <label className="field-label">Year total</label>
                <p className="total-box">{fmt(yearBudget, "Tangible")}</p>
              </div>
            </div>
            <div className="weights-grid">
              <div>
                <label className="field-label">Return weight</label>
                <input type="number" value={settings.wb} onChange={(e) => setSettings({ ...settings, wb: e.target.value })} />
              </div>
              <div>
                <label className="field-label">Risk weight</label>
                <input type="number" value={settings.wr} onChange={(e) => setSettings({ ...settings, wr: e.target.value })} />
              </div>
              <div>
                <label className="field-label">Strategic weight</label>
                <input type="number" value={settings.ws} onChange={(e) => setSettings({ ...settings, ws: e.target.value })} />
              </div>
              <div>
                <label className="field-label">Readiness weight</label>
                <input type="number" value={settings.wd} onChange={(e) => setSettings({ ...settings, wd: e.target.value })} />
              </div>
            </div>
            <p className={weightTotal === 100 ? "hint" : "error"}>Weights total: {weightTotal} (must be 100)</p>
            <button className="primary-btn" onClick={saveSettings}>Save budget and weights</button>
          </>
        ) : (
          <p className="hint">
            Budget {data.year}: Q1 {fmt(data.budgets["1"], "Tangible")}, Q2 {fmt(data.budgets["2"], "Tangible")},
            Q3 {fmt(data.budgets["3"], "Tangible")}, Q4 {fmt(data.budgets["4"], "Tangible")}. Weights: return {data.weights.benefit},
            risk {data.weights.risk}, strategic {data.weights.strategic}, readiness {data.weights.readiness}.
            Only an Admin can change them.
          </p>
        )}
      </div>

      {message && <p className="success">{message}</p>}
      {error && <p className="error">{error}</p>}

      <h3 className="section-title">{viewName}</h3>
      <div className="cards-row four">
        <div className="stat-card"><span>Budget</span><strong>{view.budget > 0 ? fmt(view.budget, "Tangible") : "Not set"}</strong></div>
        <div className="stat-card"><span>Requested ({view.projects} projects)</span><strong>{fmt(view.requested, "Tangible")}</strong></div>
        <div className="stat-card">
          <span>Within budget ({view.funded_count} projects)</span>
          <strong>{fmt(view.funded_investment, "Tangible")}</strong>
        </div>
        <div className="stat-card"><span>Budget left</span><strong>{view.budget > 0 ? fmt(view.remaining, "Tangible") : "-"}</strong></div>
      </div>

      <div className="panel">
        <h3>Quarter by quarter, {data.year}</h3>
        <div className="legend">
          <span><i className="dot blue" /> Budget</span>
          <span><i className="dot amber" /> Requested</span>
          <span><i className="dot green" /> Within budget</span>
        </div>
        {data.quarters.map((x) => (
          <div className="month-block" key={x.quarter}>
            <strong>Q{x.quarter}</strong>
            <span className="hint"> · {x.projects} projects, {x.funded_count} within budget</span>
            <div className="bar-row">
              <span className="bar-label">Budget</span>
              <div className="bar-track"><div className="bar-fill blue" style={{ width: `${(x.budget / quarterMax) * 100}%` }} /></div>
              <span className="bar-value wide">{fmt(x.budget, "Tangible")}</span>
            </div>
            <div className="bar-row">
              <span className="bar-label">Requested</span>
              <div className="bar-track"><div className="bar-fill amber" style={{ width: `${(x.requested / quarterMax) * 100}%` }} /></div>
              <span className="bar-value wide">{fmt(x.requested, "Tangible")}</span>
            </div>
            <div className="bar-row">
              <span className="bar-label">Within budget</span>
              <div className="bar-track"><div className="bar-fill green" style={{ width: `${(x.funded_investment / quarterMax) * 100}%` }} /></div>
              <span className="bar-value wide">{fmt(x.funded_investment, "Tangible")}</span>
            </div>
          </div>
        ))}
        <p className="hint">Money does not move between quarters. Unused budget in one quarter is not available to another.</p>
      </div>

      {data.ranked.length > 0 && (
        <div className="panel">
          <h3>Investment requested vs expected yearly benefit ({viewName})</h3>
          <div className="legend">
            <span><i className="dot blue" /> Investment requested</span>
            <span><i className="dot green" /> Expected yearly benefit</span>
          </div>
          {data.ranked.map((r) => (
            <div className="month-block" key={r.id}>
              <strong>{r.title}</strong>
              <div className="bar-row">
                <span className="bar-label">Investment</span>
                <div className="bar-track">
                  <div className="bar-fill blue" style={{ width: `${(r.investment / chartMax) * 100}%` }} />
                </div>
                <span className="bar-value wide">{fmt(r.investment, "Tangible")}</span>
              </div>
              <div className="bar-row">
                <span className="bar-label">Benefit</span>
                <div className="bar-track">
                  <div className="bar-fill green" style={{ width: `${(r.annual_benefit / chartMax) * 100}%` }} />
                </div>
                <span className="bar-value wide">{fmt(r.annual_benefit, "Tangible")}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      <h3 className="section-title">Ranked list, {viewName}</h3>
      {data.ranked.length === 0 && (
        <p className="hint">No project is planned for {viewName}. Add inputs from the list below, or choose another period.</p>
      )}
      {data.ranked.length > 0 && (
        <>
          {q !== 0 && <p className="hint">Rank is the position among all projects of {data.year}.</p>}
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Project</th>
                  <th>Quarter</th>
                  <th>Stage</th>
                  <th>Investment</th>
                  <th>Yearly benefit</th>
                  <th>Risk</th>
                  <th>Strategic</th>
                  <th>Readiness</th>
                  <th>Score</th>
                  <th>Budget</th>
                  <th>Why</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {data.ranked.map((r) => (
                  <tr key={r.id}>
                    <td><strong>{r.rank}</strong></td>
                    <td><Link to={`/projects/${r.id}`}>{r.title}</Link></td>
                    <td>Q{r.quarter} {r.year}</td>
                    <td><span className="stage-badge">{r.stage}</span></td>
                    <td>{fmt(r.investment, "Tangible")}</td>
                    <td>{fmt(r.annual_benefit, "Tangible")}</td>
                    <td>{r.risk}</td>
                    <td>{r.strategic}/5</td>
                    <td>{r.readiness}/5</td>
                    <td>
                      <div className="mini-track">
                        <div className="mini-fill" style={{ width: `${Math.min(r.score, 100)}%` }} />
                      </div>
                      {r.score}
                    </td>
                    <td>
                      {r.decision && (
                        <span className={`status-badge ${r.decision === "Within budget" ? "approved" : "rejected"}`}>
                          {r.decision}
                        </span>
                      )}
                    </td>
                    <td className="why-cell">{r.reasons.join("; ")}</td>
                    <td>
                      {r.can_edit && (
                        <button className="secondary-btn small-btn" onClick={() => openEdit(r)}>Edit</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {data.missing.length > 0 && (
        <>
          <h3 className="section-title">Projects without priority inputs</h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Project</th>
                  <th>Department</th>
                  <th>Stage</th>
                  <th>Owner</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {data.missing.map((m) => (
                  <tr key={m.id}>
                    <td>{m.title}</td>
                    <td>{m.department}</td>
                    <td><span className="stage-badge">{m.stage}</span></td>
                    <td>{m.owner}</td>
                    <td>
                      {m.can_edit ? (
                        <button className="secondary-btn small-btn" onClick={() => openEdit(m)}>Add inputs</button>
                      ) : (
                        <span className="hint">Owner adds these</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {editing && (
        <div className="panel edit-panel">
          <h3>Priority inputs: {editing.title}</h3>
          <p className="hint">Enter every amount in ₹. For a time-saving project, enter what the saved hours are worth in money.</p>
          <div className="sim-grid">
            <div>
              <label className="field-label">Year the investment is needed</label>
              <select value={form.year} onChange={(e) => setForm({ ...form, year: e.target.value })}>
                {yearOptions.map((y) => (
                  <option key={y} value={String(y)}>{y}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="field-label">Quarter the investment is needed</label>
              <select value={form.quarter} onChange={(e) => setForm({ ...form, quarter: e.target.value })}>
                {QUARTERS.map((n) => (
                  <option key={n} value={n}>Q{n}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="field-label">Investment requested (₹)</label>
              <input type="number" value={form.investment} onChange={(e) => setForm({ ...form, investment: e.target.value })} />
            </div>
            <div>
              <label className="field-label">Expected yearly benefit (₹)</label>
              <input type="number" value={form.benefit} onChange={(e) => setForm({ ...form, benefit: e.target.value })} />
            </div>
            <div>
              <label className="field-label">Risk level</label>
              <select value={form.risk} onChange={(e) => setForm({ ...form, risk: e.target.value })}>
                {RISKS.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="field-label">Strategic importance (1 low, 5 high)</label>
              <select value={form.strategic} onChange={(e) => setForm({ ...form, strategic: e.target.value })}>
                {SCORES.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="field-label">Readiness to start (1 low, 5 high)</label>
              <select value={form.readiness} onChange={(e) => setForm({ ...form, readiness: e.target.value })}>
                {SCORES.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="decision-form">
            <button className="primary-btn" onClick={saveInputs}>Save inputs</button>
            <button className="secondary-btn" onClick={() => setEditing(null)}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}

export default Priorities;