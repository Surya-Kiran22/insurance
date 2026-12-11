import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../lib/auth";
import { errText } from "../lib/api";

type Person = { id: string; email: string; full_name: string | null; staff_role: string; status: string };
type Grant = { id: number; purpose: string; scope: string; application_no: string | null; expires_at: string; user: Person | null };

export default function Grants() {
  const { authed } = useAuth();
  const [staff, setStaff] = useState<Person[]>([]);
  const [grants, setGrants] = useState<Grant[]>([]);
  const [userId, setUserId] = useState("");
  const [purpose, setPurpose] = useState<"view" | "approve">("view");
  const [scope, setScope] = useState<"day" | "month" | "year" | "application">("application");
  const [appNo, setAppNo] = useState("");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [g, s] = await Promise.all([authed<{ grants: Grant[] }>("/api/grants"), authed<{ staff: Person[] }>("/api/staff")]);
      setGrants(g.grants); setStaff(s.staff.filter((p) => p.status === "active" && ["clerk", "supervisor", "manager"].includes(p.staff_role)));
    } catch (e) { setErr(errText(e)); }
  }, [authed]);
  useEffect(() => { void load(); }, [load]);

  const needApp = purpose === "view" || scope === "application";
  async function add(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(""); setMsg("");
    try {
      await authed("/api/grants", { method: "POST", body: JSON.stringify({ userId, purpose, scope: purpose === "view" ? "application" : scope, applicationNo: needApp ? appNo.trim().toUpperCase() : undefined }) });
      setMsg("Right granted."); setAppNo(""); await load();
    } catch (x) { setErr(errText(x)); } finally { setBusy(false); }
  }
  return (
    <>
      <h1>Access rights</h1>
      <p className="dash-sub">Time-limited rights. "View" opens one approved application's full details. "Approve" lets someone approve applications they normally could not, for a day, month, year (IST) or one application.</p>
      {err && <div className="alert error" role="alert">{err}</div>}{msg && <div className="alert ok" role="status">{msg}</div>}
      <form className="grid" onSubmit={add}>
        <div className="field"><label htmlFor="g-u">Person</label>
          <select id="g-u" value={userId} onChange={(e) => setUserId(e.target.value)} required><option value="">Select</option>{staff.map((p) => <option key={p.id} value={p.id}>{p.full_name ?? p.email} ({p.staff_role})</option>)}</select></div>
        <div className="field"><label htmlFor="g-p">Right</label>
          <select id="g-p" value={purpose} onChange={(e) => setPurpose(e.target.value as "view" | "approve")}><option value="view">View full details</option><option value="approve">Approve</option></select></div>
        {purpose === "approve" && <div className="field"><label htmlFor="g-s">Valid for</label>
          <select id="g-s" value={scope} onChange={(e) => setScope(e.target.value as typeof scope)}><option value="application">One application (30 days)</option><option value="day">Today</option><option value="month">This month</option><option value="year">This year</option></select></div>}
        {needApp && <div className="field"><label htmlFor="g-a">Application number</label><input id="g-a" value={appNo} onChange={(e) => setAppNo(e.target.value)} placeholder="AGT-..." required /></div>}
        <div className="field full"><button className="btn" disabled={busy || !userId}>Grant</button></div>
      </form>
      <h2 className="dash-h2">Active rights</h2>
      <div className="tablewrap"><table className="kv wide"><thead><tr><th>Person</th><th>Right</th><th>Scope</th><th>Expires</th><th /></tr></thead><tbody>
        {grants.map((g) => <tr key={g.id}><td>{g.user?.full_name ?? g.user?.email}</td><td>{g.purpose}</td><td>{g.application_no ?? g.scope}</td><td>{new Date(g.expires_at).toLocaleString("en-IN")}</td>
          <td><button className="btn secondary" onClick={() => void authed(`/api/grants/${g.id}`, { method: "DELETE" }).then(load).catch((e) => setErr(errText(e)))}>Revoke</button></td></tr>)}
        {!grants.length && <tr><td colSpan={5}>None active.</td></tr>}
      </tbody></table></div>
    </>
  );
}
