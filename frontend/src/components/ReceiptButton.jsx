import { useEffect, useState } from "react";
import axios from "axios";

const API = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";

function ReceiptButton({ projectId }) {
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const headers = { Authorization: `Bearer ${localStorage.getItem("token")}` };

  useEffect(() => {
    axios
      .get(`${API}/projects/${projectId}/receipt/status`, { headers })
      .then((res) => setAvailable(res.data.available))
      .catch(() => setAvailable(false));
  }, [projectId]);

  async function download() {
    setError("");
    setBusy(true);
    try {
      const res = await axios.get(`${API}/projects/${projectId}/receipt`, {
        headers,
        responseType: "blob",
      });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = `value-receipt-${projectId}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setError("Could not create the receipt. Try again.");
    }
    setBusy(false);
  }

  if (!available) return null;

  return (
    <div className="receipt-box">
      <p><strong>This project is fully approved.</strong> You can download its Value Receipt, with a QR code to verify it.</p>
      <button className="primary-btn" onClick={download} disabled={busy}>
        {busy ? "Creating..." : "Download Value Receipt (PDF)"}
      </button>
      {error && <p className="error">{error}</p>}
    </div>
  );
}

export default ReceiptButton;