import { useEffect, useState } from "react";
import axios from "axios";
import { fmt } from "../format";

const API = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";

function Simulator() {
  const [projects, setProjects] = useState([]);
  const [projectId, setProjectId] = useState("");
  const [baseAnnual, setBaseAnnual] = useState("");
  const [baseAdoption, setBaseAdoption] = useState("80");
  const [adoption, setAdoption] = useState("50");
  const [delay, setDelay] = useState("0");
  const [change, setChange] = useState("0");
  const [investment, setInvestment] = useState("0");
  const [result, setResult] = useState(null);
  const [scenarios, setScenarios] = useState([]);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);

  const headers = { Authorization: `Bearer ${localStorage.getItem("token")}` };

  const selected = projects.find((p) => String(p.id) === String(projectId));
  const type = selected ? selected.benefit_type : "Tangible";

  function payload() {
    return {
      project_id: Number(projectId),
      base_annual: Number(baseAnnual),
      base_adoption: Number(baseAdoption),
      scenario_adoption: Number(adoption),
      delay_months: Math.round(Number(delay || 0)),
      benefit_change_pct: Number(change || 0),
      investment: Number(investment || 0),
    };
  }

  function showError(err, fallback) {
    if (err.response && typeof err.response.data.detail === "string") {
      setError(err.response.data.detail);
    } else {
      setError(fallback);
    }
  }

  useEffect(() => {
    axios
      .get(`${API}/simulator/projects`, { headers })
      .then((res) => {
        setProjects(res.data);
        if (res.data.length > 0) {
          setProjectId(String(res.data[0].id));
          setBaseAnnual(String(res.data[0].target_value));
        }
      })
      .catch(() => setError("Could not load projects. Please log in again."))
      .finally(() => setLoading(false));
  }, []);

  function loadScenarios() {
    if (!projectId) return;
    axios
      .get(`${API}/simulator/scenarios/${projectId}`, { headers })
      .then((res) => setScenarios(res.data))
      .catch(() => setScenarios([]));
  }

  useEffect(() => {
    loadScenarios();
  }, [projectId]);

  useEffect(() => {
    if (!projectId || baseAnnual === "" || baseAdoption === "" || adoption === "") {
      setResult(null);
      return undefined;
    }
    const timer = setTimeout(() => {
      axios
        .post(`${API}/simulator/estimate`, payload(), { headers })
        .then((res) => {
          setResult(res.data);
          setError("");
        })
        .catch((err) => {
          setResult(null);
          showError(err, "Check the values you entered.");
        });
    }, 300);
    return () => clearTimeout(timer);
  }, [projectId, baseAnnual, baseAdoption, adoption, delay, change, investment]);

  function chooseProject(id) {
    setProjectId(id);
    setMessage("");
    setError("");
    const p = projects.find((x) => String(x.id) === id);
    if (p) setBaseAnnual(String(p.target_value));
  }

  async function saveScenario() {
    setError("");
    setMessage("");
    if (!name.trim()) {
      setError("Give the scenario a name before saving");
      return;
    }
    try {
      await axios.post(`${API}/simulator/scenarios`, { ...payload(), name, note }, { headers });
      setMessage("Scenario saved. It does not change the project's real values.");
      setName("");
      setNote("");
      loadScenarios();
    } catch (err) {
      showError(err, "Could not save the scenario.");
    }
  }

  async function removeScenario(id) {
    setError("");
    setMessage("");
    try {
      await axios.delete(`${API}/simulator/scenario/${id}`, { headers });
      loadScenarios();
    } catch (err) {
      showError(err, "Could not delete the scenario.");
    }
  }

  if (loading) return <p>Loading...</p>;
  if (projects.length === 0) {
    return (
      <div>
        <h1>Decision Impact Simulator</h1>
        <p>No projects yet. Create a project first.</p>
      </div>
    );
  }

  const planValue = Number(baseAnnual || 0);
  const difference = result ? result.annual - planValue : 0;
  const differencePct = result && planValue > 0 ? Math.round((difference / planValue) * 100) : 0;
  const chartMax = result ? Math.max(1, planValue, ...result.sensitivity.map((s) => s.annual)) : 1;
  const compareMax = Math.max(1, planValue, ...scenarios.map((s) => s.annual_estimate));

  return (
    <div className="feature-page">
      <h1>Decision Impact Simulator</h1>
      <div className="next-box">
        <p>
          <strong>Estimates only.</strong> This page tests "what if" changes. The results are not
          guaranteed savings, and saved scenarios never change the real values of a project.
        </p>
      </div>

      <label className="field-label">Project</label>
      <select className="wide-select" value={projectId} onChange={(e) => chooseProject(e.target.value)}>
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.title} ({p.stage}, {p.benefit_type === "Intangible" ? "hours" : "₹"})
          </option>
        ))}
      </select>

      <div className="sim-grid">
        <div>
          <label className="field-label">
            Expected annual benefit in the plan ({type === "Intangible" ? "hours" : "₹"})
          </label>
          <input type="number" value={baseAnnual} onChange={(e) => setBaseAnnual(e.target.value)} />
        </div>
        <div>
          <label className="field-label">Adoption the plan assumes (%)</label>
          <input type="number" value={baseAdoption} onChange={(e) => setBaseAdoption(e.target.value)} />
        </div>
        <div>
          <label className="field-label">Adoption in this scenario (%)</label>
          <input type="number" value={adoption} onChange={(e) => setAdoption(e.target.value)} />
        </div>
        <div>
          <label className="field-label">Delay before benefits start (months)</label>
          <input type="number" value={delay} onChange={(e) => setDelay(e.target.value)} />
        </div>
        <div>
          <label className="field-label">Change in benefit per user (%)</label>
          <input type="number" value={change} onChange={(e) => setChange(e.target.value)} />
        </div>
        <div>
          <label className="field-label">Investment, optional (same unit)</label>
          <input type="number" value={investment} onChange={(e) => setInvestment(e.target.value)} />
        </div>
      </div>

      {error && <p className="error">{error}</p>}

      {result && (
        <>
          <div className="cards-row four">
            <div className="stat-card">
              <span>Estimated annual benefit</span>
              <strong>{fmt(result.annual, type)}</strong>
            </div>
            <div className="stat-card">
              <span>Compared with the plan</span>
              <strong className={difference < 0 ? "down" : "up"}>
                {difference >= 0 ? "+" : "-"}{fmt(Math.abs(difference), type)} ({differencePct}%)
              </strong>
            </div>
            <div className="stat-card">
              <span>First-year benefit</span>
              <strong>{fmt(result.first_year, type)}</strong>
            </div>
            <div className="stat-card">
              <span>Payback</span>
              <strong>{result.payback_months === null ? "-" : `${result.payback_months} months`}</strong>
            </div>
          </div>

          <div className="panel">
            <h3>Adoption level vs estimated annual benefit</h3>
            <p className="hint">
              Same assumptions, different adoption. Blue is the adoption the plan assumes, green is your scenario.
            </p>
            {result.sensitivity.map((s) => {
              const isScenario = s.adoption === Math.round(Number(adoption));
              const isPlan = s.adoption === Math.round(Number(baseAdoption));
              return (
                <div className="bar-row" key={s.adoption}>
                  <span className="bar-label">{s.adoption}%</span>
                  <div className="bar-track">
                    <div
                      className={`bar-fill ${isScenario ? "green" : isPlan ? "blue" : "faded"}`}
                      style={{ width: `${(s.annual / chartMax) * 100}%` }}
                    />
                  </div>
                  <span className="bar-value wide">{fmt(s.annual, type)}</span>
                </div>
              );
            })}
          </div>
        </>
      )}

      <div className="panel">
        <h3>Save this scenario</h3>
        <div className="decision-form">
          <input placeholder="Scenario name, e.g. Low adoption" value={name} onChange={(e) => setName(e.target.value)} />
          <input placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="primary-btn" onClick={saveScenario} disabled={!result}>Save scenario</button>
        </div>
        {message && <p className="success">{message}</p>}
      </div>

      <h3 className="section-title">Saved scenarios for this project</h3>
      {scenarios.length === 0 && <p className="hint">No saved scenarios yet.</p>}
      {scenarios.length > 0 && (
        <>
          <div className="panel">
            <h3>Compare scenarios</h3>
            <div className="bar-row">
              <span className="bar-label wide">Current plan</span>
              <div className="bar-track">
                <div className="bar-fill blue" style={{ width: `${(planValue / compareMax) * 100}%` }} />
              </div>
              <span className="bar-value wide">{fmt(planValue, type)}</span>
            </div>
            {scenarios.map((s) => (
              <div className="bar-row" key={s.id}>
                <span className="bar-label wide">{s.name}</span>
                <div className="bar-track">
                  <div className="bar-fill green" style={{ width: `${(s.annual_estimate / compareMax) * 100}%` }} />
                </div>
                <span className="bar-value wide">{fmt(s.annual_estimate, type)}</span>
              </div>
            ))}
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Adoption</th>
                  <th>Delay</th>
                  <th>Benefit change</th>
                  <th>Annual estimate</th>
                  <th>First year</th>
                  <th>Payback</th>
                  <th>Saved by</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {scenarios.map((s) => (
                  <tr key={s.id}>
                    <td>{s.name}</td>
                    <td>{s.scenario_adoption}%</td>
                    <td>{s.delay_months} mo</td>
                    <td>{s.benefit_change_pct}%</td>
                    <td>{fmt(s.annual_estimate, type)}</td>
                    <td>{fmt(s.first_year_estimate, type)}</td>
                    <td>{s.payback_months === null ? "-" : `${s.payback_months} mo`}</td>
                    <td>{s.saved_by} · {s.saved_at}</td>
                    <td>
                      {s.can_delete && (
                        <button className="reject-btn" onClick={() => removeScenario(s.id)}>Delete</button>
                      )}
                    </td>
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

export default Simulator;