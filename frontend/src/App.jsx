import { BrowserRouter, Routes, Route, NavLink, useNavigate } from "react-router-dom";
import "./App.css";
import ProtectedRoute from "./ProtectedRoute";
import { ALL, OWNER_ADMIN, ADMIN_ONLY, OVERLAP_VIEW, FEATURE_ROLES, MENU } from "./roles";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Projects from "./pages/Projects";
import ProjectDetails from "./pages/ProjectDetails";
import NewProject from "./pages/NewProject";
import PlannedValue from "./pages/PlannedValue";
import RealizedValue from "./pages/RealizedValue";
import Approvals from "./pages/Approvals";
import Reports from "./pages/Reports";
import Users from "./pages/Users";
import Verify from "./pages/Verify";
import Duplicates from "./pages/Duplicates";
import Simulator from "./pages/Simulator";
import Priorities from "./pages/Priorities";
import Adoption from "./pages/Adoption";

function Sidebar() {
  const navigate = useNavigate();
  const token = localStorage.getItem("token");
  const name = localStorage.getItem("name");
  const role = localStorage.getItem("role");

  function logout() {
    localStorage.clear();
    navigate("/");
    window.location.reload();
  }

  return (
    <nav className="sidebar">
      <h2>VRO</h2>
      {token ? (
        <>
          <div className="user-info">
            <strong>{name}</strong>
            <span>{role}</span>
          </div>
          {MENU.filter((m) => m.roles.includes(role)).map((m) => (
            <NavLink key={m.to} to={m.to}>{m.label}</NavLink>
          ))}
          <button className="logout-btn" onClick={logout}>Logout</button>
        </>
      ) : (
        <NavLink to="/">Login</NavLink>
      )}
    </nav>
  );
}

function App() {
  return (
    <BrowserRouter>
      <div className="layout">
        <Sidebar />
        <main className="content">
          <Routes>
            <Route path="/" element={<Login />} />
            <Route path="/verify/:code" element={<Verify />} />
            <Route path="/dashboard" element={<ProtectedRoute roles={ALL}><Dashboard /></ProtectedRoute>} />
            <Route path="/projects" element={<ProtectedRoute roles={ALL}><Projects /></ProtectedRoute>} />
            <Route path="/projects/:id" element={<ProtectedRoute roles={ALL}><ProjectDetails /></ProtectedRoute>} />
            <Route path="/new-project" element={<ProtectedRoute roles={OWNER_ADMIN}><NewProject /></ProtectedRoute>} />
            <Route path="/planned-value" element={<ProtectedRoute roles={OWNER_ADMIN}><PlannedValue /></ProtectedRoute>} />
            <Route path="/realized-value" element={<ProtectedRoute roles={OWNER_ADMIN}><RealizedValue /></ProtectedRoute>} />
            <Route path="/approvals" element={<ProtectedRoute roles={ALL}><Approvals /></ProtectedRoute>} />
            <Route path="/reports" element={<ProtectedRoute roles={ALL}><Reports /></ProtectedRoute>} />
            <Route path="/duplicates" element={<ProtectedRoute roles={OVERLAP_VIEW}><Duplicates /></ProtectedRoute>} />
            <Route path="/simulator" element={<ProtectedRoute roles={FEATURE_ROLES}><Simulator /></ProtectedRoute>} />
            <Route path="/priorities" element={<ProtectedRoute roles={FEATURE_ROLES}><Priorities /></ProtectedRoute>} />
            <Route path="/adoption" element={<ProtectedRoute roles={FEATURE_ROLES}><Adoption /></ProtectedRoute>} />
            <Route path="/users" element={<ProtectedRoute roles={ADMIN_ONLY}><Users /></ProtectedRoute>} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
}

export default App;