import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import axios from "axios";
import { fmt } from "../format";

const API = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";

function Verify() {
  const { code } = useParams();
  const [data, setData] = useState(null);
  const [invalid, setInvalid] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    axios
      .get(`${API}/verify/${code}`)
      .then((res) => setData(res.data))
      .catch(() => setInvalid(true))
      .finally(() => setLoading(false));
  }, [code]);

  if (loading) return <p>Checking the receipt...</p>;

  if (invalid) {
    return (
      <div>
        <h1>Receipt verification</h1>
        <div className="verify-bad">
          <strong>This receipt could not be verified.</strong>
          <p>The receipt number <code>{code}</code> does not match any approved project.</p>
        </div>
      </div>
    );
  }

  const t = data.benefit_type;

  return (
    <div>
      <h1>Receipt verification</h1>
      <div className="verify-card">
        <span className="verify-ok">✔ Verified receipt</span>
        <p className="hint">{data.code} · Issued {data.issued_at}</p>
        <h2>{data.title}</h2>

        <div className="details-grid">
          <div><span>Department</span><strong>{data.department}</strong></div>
          <div><span>Owner</span><strong>{data.owner}</strong></div>
          <div><span>KPI</span><strong>{data.kpi}</strong></div>
          <div><span>Benefit type</span><strong>{t === "Intangible" ? "Time saved" : "Money"}</strong></div>
          <div><span>Target</span><strong>{fmt(data.target_value, t)}</strong></div>
          <div><span>Planned</span><strong>{fmt(data.planned_value, t)}</strong></div>
          <div><span>Realized</span><strong>{fmt(data.realized_value, t)}</strong></div>
          <div><span>Achievement</span><strong>{data.achievement}%</strong></div>
        </div>

        <h3>Approval trail</h3>
        <ul className="trail">
          {data.steps.map((s, i) => (
            <li key={i}>
              <strong>{s.step}: {s.status}</strong>
              <span>{s.by} ({s.role}) · {s.at}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default Verify;