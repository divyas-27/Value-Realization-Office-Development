import { useState } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";

const API = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";
const DEPARTMENTS = ["Finance", "IT", "HR", "Operations", "Sales", "Marketing"];

function NewProject() {
  const [title, setTitle] = useState("");
  const [department, setDepartment] = useState("Finance");
  const [benefitType, setBenefitType] = useState("Tangible");
  const [kpi, setKpi] = useState("");
  const [baseline, setBaseline] = useState("");
  const [target, setTarget] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const unit = benefitType === "Intangible" ? "hours" : "₹";

  async function handleSubmit(e) {
    e.preventDefault();
    if (!title.trim() || !kpi.trim() || target === "" || targetDate === "") {
      setError("Please fill title, KPI, target value and target date");
      return;
    }
    setError("");
    setLoading(true);
    try {
      const res = await axios.post(
        `${API}/projects`,
        {
          title,
          department,
          kpi,
          benefit_type: benefitType,
          baseline_value: Number(baseline || 0),
          target_value: Number(target),
          target_date: targetDate,
        },
        { headers: { Authorization: `Bearer ${localStorage.getItem("token")}` } }
      );
      navigate(`/projects/${res.data.id}`);
    } catch (err) {
      if (err.response && err.response.data && typeof err.response.data.detail === "string") {
        setError(err.response.data.detail);
      } else {
        setError("Could not save the project. Check the values and try again.");
      }
    }
    setLoading(false);
  }

  return (
    <div className="form-page">
      <h1>New Project</h1>
      <p className="hint">The project starts at the Idea stage.</p>

      <form onSubmit={handleSubmit}>
        <label>Project title</label>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Invoice automation" />

        <label>Department</label>
        <select value={department} onChange={(e) => setDepartment(e.target.value)}>
          {DEPARTMENTS.map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>

        <label>Benefit type</label>
        <select value={benefitType} onChange={(e) => setBenefitType(e.target.value)}>
          <option value="Tangible">Tangible (money, ₹)</option>
          <option value="Intangible">Intangible (time saved, hours)</option>
        </select>

        <label>KPI / metric</label>
        <input
          value={kpi}
          onChange={(e) => setKpi(e.target.value)}
          placeholder={benefitType === "Intangible" ? "e.g. Hours saved per month" : "e.g. Cost saved per month"}
        />

        <label>Baseline value ({unit})</label>
        <input type="number" value={baseline} onChange={(e) => setBaseline(e.target.value)} placeholder="0" />

        <label>Target value ({unit})</label>
        <input type="number" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="e.g. 100" />

        <label>Target date</label>
        <input type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} />

        {error && <p className="error">{error}</p>}

        <button type="submit" disabled={loading}>
          {loading ? "Saving..." : "Create project"}
        </button>
      </form>
    </div>
  );
}

export default NewProject;