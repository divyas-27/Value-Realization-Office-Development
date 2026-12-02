import { useEffect, useState } from "react";
import axios from "axios";

const API = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";
const ROLES = ["Benefit Owner", "Reviewer", "Finance Manager", "Leadership", "Admin"];

function Users() {
  const [users, setUsers] = useState([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("Benefit Owner");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  const headers = { Authorization: `Bearer ${localStorage.getItem("token")}` };

  function load() {
    axios
      .get(`${API}/users`, { headers })
      .then((res) => setUsers(res.data))
      .catch(() => setError("Could not load users."));
  }

  useEffect(() => {
    load();
  }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setMessage("");
    if (!name.trim() || !email.trim() || !password) {
      setError("Please fill name, email and password");
      return;
    }
    setSaving(true);
    try {
      await axios.post(`${API}/users`, { name, email, password, role }, { headers });
      setMessage("User created");
      setName("");
      setEmail("");
      setPassword("");
      load();
    } catch (err) {
      if (err.response && typeof err.response.data.detail === "string") {
        setError(err.response.data.detail);
      } else {
        setError("Could not create the user.");
      }
    }
    setSaving(false);
  }

  return (
    <div className="users-page">
      <h1>Users</h1>

      <form onSubmit={handleSubmit} className="form-page">
        <h3>Create a user</h3>
        <label>Name</label>
        <input value={name} onChange={(e) => setName(e.target.value)} />

        <label>Email</label>
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />

        <label>Password (at least 6 characters)</label>
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />

        <label>Role</label>
        <select value={role} onChange={(e) => setRole(e.target.value)}>
          {ROLES.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>

        {error && <p className="error">{error}</p>}
        {message && <p className="success">{message}</p>}

        <button type="submit" disabled={saving}>
          {saving ? "Saving..." : "Create user"}
        </button>
      </form>

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Role</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>{u.name}</td>
                <td>{u.email}</td>
                <td><span className="stage-badge">{u.role}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default Users;