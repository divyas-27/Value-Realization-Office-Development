import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import {
  Target,
  ClipboardList,
  TrendingUp,
  Award,
  LayoutDashboard,
  Coins,
  Clock3,
  Lightbulb,
  Star,
  AlertTriangle,
  Timer,
  Info
} from "lucide-react";

const API = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";
const STAGE_COLORS = {
  Idea: "#5d8e78",
  Planning: "#979b6efa",
  Execution: "#b18b53",
  Delivery: "#718B84",
  Approval: "#B77C78",
};

const LEVEL_COLORS = {
  low: "#B96C63",
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const TONE_ICON = {
  red: <AlertTriangle size={17} strokeWidth={1.8} />,
  amber: <Timer size={17} strokeWidth={1.8} />,
  green: <TrendingUp size={17} strokeWidth={1.8} />,
  blue: <Info size={17} strokeWidth={1.8} />
};

function rupees(n) {
  return "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
}

function compact(n) {
  const v = Number(n || 0);
  if (v >= 10000000) return `₹${(v / 10000000).toFixed(2)}Cr`;
  if (v >= 100000) return `₹${(v / 100000).toFixed(2)}L`;
  return rupees(v);
}

function trim(x) {
  return Number(x.toFixed(2)).toString();
}

function axisLabel(v, top) {
  if (top >= 100000) return `${trim(v / 100000)}L`;
  if (top >= 1000) return `${trim(v / 1000)}K`;
  return trim(v);
}

function niceScale(max) {
  if (!(max > 0)) return { top: 1, ticks: [0, 1] };
  const rough = max / 3;
  const pow = Math.pow(10, Math.floor(Math.log10(rough)));
  const frac = rough / pow;
  const nice = frac <= 1 ? 1 : frac <= 2 ? 2 : frac <= 5 ? 5 : 10;
  const step = nice * pow;
  const top = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = 0; v <= top + step / 1000; v += step) ticks.push(v);
  return { top, ticks };
}

function monthLabel(m) {
  const parts = m.split("-");
  return `${MONTHS[Number(parts[1]) - 1]} ${parts[0].slice(2)}`;
}

function amountText(value, type) {
  return type === "Intangible" ? `${Number(value || 0)} hrs` : rupees(value);
}

/* ---------- small chart pieces ---------- */
function Donut({ segments, size, children }) {
  const total = segments.reduce((sum, s) => sum + s.value, 0);
  let acc = 0;
  const stops =
    total === 0
      ? "#e5e7eb 0deg 360deg"
      : segments
          .filter((s) => s.value > 0)
          .map((s) => {
            const start = (acc / total) * 360;
            acc += s.value;
            return `${s.color} ${start}deg ${(acc / total) * 360}deg`;
          })
          .join(", ");
  return (
    <div className="vd-donut" style={{ background: `conic-gradient(${stops})`, width: size, height: size }}>
      <div className="vd-donut-hole">{children}</div>
    </div>
  );
}

function BarChart({ money }) {
  const bars = [
    { name: "Target", value: money.target, cls: "vd-bar-blue" },
    { name: "Planned", value: money.planned, cls: "vd-bar-purple" },
    { name: "Realized", value: money.realized, cls: "vd-bar-green" },
  ];
  const { top, ticks } = niceScale(Math.max(...bars.map((b) => b.value)));
  return (
    <div className="vd-bars">
      <div className="vd-axis">
        {[...ticks].reverse().map((t) => (
          <span key={t}>{axisLabel(t, top)}</span>
        ))}
      </div>
      <div className="vd-plotwrap">
        <div className="vd-plot">
          {ticks.map((t) => (
            <i key={t} className="vd-gridline" style={{ bottom: `${(t / top) * 100}%` }} />
          ))}
          <div className="vd-bar-row">
            {bars.map((b) => {
              const height = b.value > 0 ? Math.max((b.value / top) * 100, 1.5) : 0.8;
              return (
                <div className="vd-bar-col" key={b.name}>
                  <span className="vd-bar-value" style={{ bottom: `calc(${height}% + 4px)` }}>{compact(b.value)}</span>
                  <div className={`vd-bar ${b.cls}`} style={{ height: `${height}%` }} />
                </div>
              );
            })}
          </div>
        </div>
        <div className="vd-names">
          {bars.map((b) => (
            <span key={b.name}>{b.name}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

function LineChart({ monthly: all }) {
  const monthly = all.filter((m) => m.realized > 0);
  if (monthly.length === 0) return <p className="hint">No realized values entered in this period.</p>;
  const W = 560;
  const H = 230;
  const L = 48;
  const R = 22;
  const T = 30;
  const B = 36;
  const { top, ticks } = niceScale(Math.max(...monthly.map((m) => m.realized)));
  const x = (i) => (monthly.length === 1 ? (L + W - R) / 2 : L + (i * (W - L - R)) / (monthly.length - 1));
  const y = (v) => T + (1 - v / top) * (H - T - B);
  // a point is "falling" when it is lower than the month before it
  const falling = (i) => i > 0 && monthly[i].realized < monthly[i - 1].realized;
  const colorOf = (i) => (falling(i) ? LEVEL_COLORS.low : "var(--primary)");
  const line = monthly.map((m, i) => `${i === 0 ? "M" : "L"}${x(i)},${y(m.realized)}`).join(" ");
  const area = `${line} L${x(monthly.length - 1)},${y(0)} L${x(0)},${y(0)} Z`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="vd-line" role="img" aria-label="Monthly realized value">
      <defs>
        <linearGradient id="vdArea" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" style={{ stopColor: "#94a3b8", stopOpacity: 0.14 }} />
          <stop offset="100%" style={{ stopColor: "#94a3b8", stopOpacity: 0 }} />
        </linearGradient>
      </defs>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="#f1f5f9" />
          <text x={L - 8} y={y(t) + 4} textAnchor="end" className="vd-svg-text">{axisLabel(t, top)}</text>
        </g>
      ))}
      <path d={area} fill="url(#vdArea)" />
      {monthly.slice(1).map((m, k) => (
        <line
          key={m.month}
          x1={x(k)}
          y1={y(monthly[k].realized)}
          x2={x(k + 1)}
          y2={y(m.realized)}
          style={{ stroke: colorOf(k + 1) }}
          strokeWidth="2.5"
          strokeLinecap="round"
        />
      ))}
      {monthly.map((m, i) => (
        <g key={m.month}>
          <circle cx={x(i)} cy={y(m.realized)} r="4" style={{ fill: colorOf(i) }} stroke="#ffffff" strokeWidth="2" />
          <text x={x(i)} y={y(m.realized) - 10} textAnchor="middle" className="vd-svg-label">{compact(m.realized)}</text>
          <text x={x(i)} y={H - 12} textAnchor="middle" className="vd-svg-text">{monthLabel(m.month)}</text>
        </g>
      ))}
    </svg>
  );
}

function Kpi({ icon, tone, label, value, aside, children }) {
  return (
    <div className={`vd-kpi vd-${tone}`}>
      <div className="vd-kpi-icon">{icon}</div>
      <div className="vd-kpi-body">
        <span className="vd-kpi-label">{label}</span>
        <strong>{value}</strong>
        {children}
      </div>
      {aside}
    </div>
  );
}

/* ---------- the whole page ---------- */
export function DashboardView({ data, year, quarter, department, onYear, onQuarter, onDepartment, onRefresh, onDetails }) {
  const money = data.money;
  const time = data.time;
  const stageSegments = Object.keys(STAGE_COLORS).map((name) => ({
    name,
    value: data.stages[name] || 0,
    color: STAGE_COLORS[name],
  }));
  const periodName =
    year !== "0" && quarter !== "0" ? `Q${quarter} ${year}` : year !== "0" ? year : quarter !== "0" ? `Q${quarter}` : "";
  const realizedBelowPlan = money.realized < money.planned;
  const achievement = Math.min(money.realized_pct, 100);
  const health = data.health.percent;

// Top Projects department and risk filters
const [deptFilter, setDeptFilter] = useState("All");
const [riskFilter, setRiskFilter] = useState("All");

const allProjects = data.top_projects || [];

const departmentsHere = [
  ...new Set(
    allProjects.map((p) => p.department).filter(Boolean)
  )
].sort();

const filteredProjects = allProjects.filter((p) =>
  (deptFilter === "All" || p.department === deptFilter) &&
  (riskFilter === "All" || p.risk === riskFilter)
);

const isFiltering =
  deptFilter !== "All" || riskFilter !== "All";

const visibleProjects = isFiltering
  ? filteredProjects
  : filteredProjects.slice(0, 5);

const clearFilters = () => {
  setDeptFilter("All");
  setRiskFilter("All");
};


  return (
    <div className="vd-page">
      <div className="vd-header">
        <div className="vd-title">
          <span className="vd-title-icon"><LayoutDashboard size={21} /></span>
          <div>
            <h1>Value Realization Dashboard</h1>
            <p>Drive Value. Track Progress. Make Informed Decisions.</p>
          </div>
        </div>
        <div className="vd-filters">
          <select value={year} onChange={(e) => onYear(e.target.value)} aria-label="Year">
            <option value="0">All years</option>
            {data.years.map((y) => (
              <option key={y} value={String(y)}>{y}</option>
            ))}
          </select>
          <select value={quarter} onChange={(e) => onQuarter(e.target.value)} aria-label="Quarter">
            <option value="0">All Quarters</option>
            <option value="1">Q1</option>
            <option value="2">Q2</option>
            <option value="3">Q3</option>
            <option value="4">Q4</option>
          </select>
          <select value={department} onChange={(e) => onDepartment(e.target.value)} aria-label="Business unit">
            <option value="">All Business Units</option>
            {data.departments.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
          <div className="vd-updated">
            <i className="vd-live" />
            <span>Last Updated:<br />{data.updated_at}</span>
          </div>
          <button className="vd-refresh" onClick={onRefresh} title="Refresh" aria-label="Refresh">⟳</button>
        </div>
      </div>

      <div className="vd-kpis">
        <Kpi icon={<Target size={20} strokeWidth={1.8}/>} tone="blue" label="Target Value" value={rupees(money.target)}>
          <span className="vd-note">100% · Total Expected Value</span>
        </Kpi>
        <Kpi icon={<ClipboardList size={20} strokeWidth={1.8}/> } tone="purple" label="Planned Value" value={rupees(money.planned)}>
          <span className="vd-note">{money.planned_pct}% of Target</span>
        </Kpi>
        <Kpi icon={<TrendingUp size={20} strokeWidth={1.8}/>} tone="green" label="Realized Value" value={rupees(money.realized)}>
          <span className={`vd-note ${realizedBelowPlan ? "down" : "up"}`}>
            {realizedBelowPlan ? "↓" : "↑"} {money.realized_pct}% of Target
          </span>
        </Kpi>
        <Kpi
          icon={<Award size={20} strokeWidth={1.8}/>}
          tone="orange"
          label="Achievement"
          value={`${money.realized_pct}%`}
          aside={
            <Donut
              size={86}
              segments={[
                { value: achievement, color: "var(--tertiary)" },
                { value: 100 - achievement, color: "#e5e7eb" },
              ]}
            />
          }
        >
          <span className="vd-note">Against Target</span>
        </Kpi>
      </div>

      <div className="vd-grid-2">
        <div className="vd-panel">
          <div className="vd-panel-head">Target vs Planned vs Realized</div>
          <div className="vd-panel-body vd-chart-split">
            <BarChart money={money} />
            <div className="vd-stats">
              <span className="vd-stat-label">Realization</span>
              <span className="vd-big">{money.realized_pct}%</span>
              <span className="vd-stat-label">Remaining</span>
              <strong className="vd-remaining">{rupees(money.remaining)}</strong>
            </div>
          </div>
        </div>
        <div className="vd-panel">
          <div className="vd-panel-head">Monthly Value Realization Trend</div>
          <div className="vd-panel-body">
           <div className="vd-legend">
              <span><i className="vd-dot" style={{ background: "var(--primary)" }} /> Rising</span>
              <span><i className="vd-dot" style={{ background: LEVEL_COLORS.low }} /> Falling</span>
            </div>
            <LineChart monthly={data.monthly} />
          </div>
        </div>
      </div>

      <div className="vd-grid-3">
        <div className="vd-panel">
          <div className="vd-panel-head">Tangible vs Intangible Benefits</div>
          <div className="vd-panel-body vd-split">
            <div>
              <span className="vd-split-title"><Coins size={17} strokeWidth={1.8}style={{ marginRight: "6px" }} /> Tangible Benefits</span>
              <strong>{rupees(money.realized)}</strong>
              <span className="vd-note">{money.realized_pct}% of Target</span>
              <div className="vd-progress"><i style={{ width: `${Math.min(money.realized_pct, 100)}%`, background: "var(--secondary)" }} /></div>
            </div>
            <div>
              <span className="vd-split-title">  <Clock3 size={17} strokeWidth={1.8}style={{ marginRight: "6px" }} />Intangible Benefits</span>
              <strong>{Number(time.realized)} hrs</strong>
              <span className="vd-note">
                {time.projects > 0 ? `${time.realized_pct}% of Target` : "No time-saving projects yet"}
              </span>
              <div className="vd-progress"><i style={{ width: `${Math.min(time.realized_pct, 100)}%`, background: "var(--vd-purple)" }} /></div>
            </div>
          </div>
        </div>

        <div className="vd-panel">
          <div className="vd-panel-head">Project Portfolio by Stage</div>
          <div className="vd-panel-body vd-stage">
            <Donut size={150} segments={stageSegments}>
              <strong className="vd-donut-number">{data.total_projects}</strong>
              <span className="vd-note">Projects</span>
            </Donut>
            <ul className="vd-legend-list">
              {stageSegments.map((s) => (
                <li key={s.name}>
                  <i className="vd-dot" style={{ background: s.color }} />
                  {s.name}
                  <b>{s.value}</b>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="vd-panel">
          <div className="vd-panel-head">
            <span>  <Lightbulb size={18} strokeWidth={1.8}style={{ marginRight: "6px" }} />Management Insights</span>
            <button onClick={onDetails}>View All →</button>
          </div>
          <div className="vd-panel-body">
            {data.insights.map((item) => (
              <div className="vd-insight" key={item.title}>
                <span className="vd-insight-icon">{TONE_ICON[item.tone]}</span>
                <div>
                  <strong>{item.title}</strong>
                  <small>{item.text}</small>
                </div>
                <span className={`vd-badge vd-badge-${item.tone}`}>{item.badge}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="vd-grid-4">
        
<div className="vd-panel">
  <div className="vd-panel-head vd-top-projects-head">
  <span>Top Projects</span>

  <div className="vd-top-projects-controls">
    <select
      value={deptFilter}
      onChange={(e) => setDeptFilter(e.target.value)}
    >
      <option value="All">All Departments</option>
      {departmentsHere.map((d) => (
        <option key={d} value={d}>{d}</option>
      ))}
    </select>

    <select
      value={riskFilter}
      onChange={(e) => setRiskFilter(e.target.value)}
    >
      <option value="All">All Risks</option>
      <option value="High">High</option>
      <option value="Medium">Medium</option>
      <option value="Low">Low</option>
    </select>
  </div>
</div>

  <div className="vd-panel-body">
    
    {visibleProjects.length === 0 ? (
      <p className="hint">
        {allProjects.length === 0
          ? "No projects yet."
          : "No projects match these filters. "}

        {isFiltering && (
          <button className="vd-clear" onClick={clearFilters}>
            Clear filters
          </button>
        )}
      </p>
    ) : (
      <div className="vd-scroll">
        <table className="vd-table">
          <thead>
            <tr>
              <th>Project Name</th>
              <th>Business Unit</th>
              <th>Planned Value</th>
              <th>Realized Value</th>
              <th>Status</th>
              <th>Risk</th>
            </tr>
          </thead>

          <tbody>
            {visibleProjects.map((p) => (
              <tr key={p.id}>
                <td>{p.title}</td>
                <td>{p.department}</td>
                <td>{amountText(p.planned, p.benefit_type)}</td>
                <td>{amountText(p.realized, p.benefit_type)}</td>
                <td>
                  <span className={`vd-pill vd-status-${p.status.replace(" ", "-").toLowerCase()}`}>
                    {p.status}
                  </span>
                </td>
                <td>
                  <span className={`vd-pill vd-risk-${(p.risk || "low").toLowerCase()}`}>
                    {p.risk || "Low"}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}

  </div>
</div>

        <div className="vd-health">
          <div>
            <span className="vd-kpi-label"><TrendingUp size={17} strokeWidth={1.8} /> Overall Portfolio Health</span>
            <strong>{health === null ? "-" : `${health}%`}</strong>
            <span className="vd-note">of planned value realized</span>
          </div>
          <p>{data.health.message}</p>
          <button onClick={onDetails}>View Details →</button>
        </div>
      </div>

      {periodName && (
        <p className="hint vd-footnote">
          Planned and realized values show what was entered in {periodName}. Target is the full target of the projects shown.
        </p>
      )}
    </div>
  );
}

/* ---------- the page that loads the data ---------- */
function Dashboard() {
  const navigate = useNavigate();
  const [year, setYear] = useState("0");
  const [quarter, setQuarter] = useState("0");
  const [department, setDepartment] = useState("");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  function load() {
    axios
      .get(`${API}/dashboard/overview`, {
        headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
        params: { year: Number(year), quarter: Number(quarter), department },
      })
      .then((res) => {
        setData(res.data);
        setError("");
      })
      .catch(() => setError("Could not load the dashboard. Please log in again."))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    load();
  }, [year, quarter, department]);

  if (loading && !data) return <p>Loading...</p>;
  if (!data) return <p className="error">{error}</p>;

  return (
    <>
      {error && <p className="error">{error}</p>}
      <DashboardView
        data={data}
        year={year}
        quarter={quarter}
        department={department}
        onYear={setYear}
        onQuarter={setQuarter}
        onDepartment={setDepartment}
        onRefresh={load}
        onDetails={() => navigate("/reports")}
      />
    </>
  );
}

export default Dashboard;