import { useCallback, useEffect, useRef, useState } from "react";
import { ApiFailure } from "../lib/api";
import { useAuth } from "../lib/auth";
import { CREATES, ROLE_LABEL } from "../lib/permissions";
import PermissionsEditor from "../components/PermissionsEditor";

type Row = {
  id: string; email: string; full_name: string | null; staff_role: string; status: string; created_at: string;
  can: { view: boolean; approve: boolean; block: boolean; permissions: boolean };
};

export default function StaffManagement() {
  const { me, authed, can } = useAuth();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [editing, setEditing] = useState<Row | null>(null);
  const [busyId, setBusyId] = useState("");
  const [form, setForm] = useState({ fullName: "", email: "", password: "" });
  const [creating, setCreating] = useState(false);
  const lock = useRef(false);

  const creatable = me?.role ? CREATES[me.role] : null;

  const load = useCallback(async () => {
    setErr("");
    try { setRows((await authed<{ staff: Row[] }>("/api/staff")).staff); }
    catch (e) { setErr((e as ApiFailure).message); setRows([]); }
  }, [authed]);
  useEffect(() => { void load(); }, [load]);

  async function act(row: Row, path: string, body?: object) {
    if (lock.current) return;
    lock.current = true; setBusyId(row.id); setErr(""); setMsg("");
    try {
      await authed(`/api/staff/${row.id}/${path}`, { method: "POST", body: JSON.stringify(body ?? {}) });
      await load();
    } catch (e) { setErr((e as ApiFailure).message); }
    finally { lock.current = false; setBusyId(""); }
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    lock.current = true; setCreating(true); setErr(""); setMsg("");
    try {
      const r = await authed<{ status: string }>("/api/staff", { method: "POST", body: JSON.stringify(form) });
      setMsg(r.status === "active"
        ? "User created and active. Share the temporary password securely."
        : "User created. They cannot sign in to anything until approved.");
      setForm({ fullName: "", email: "", password: "" });
      await load();
    } catch (e2) { setErr((e2 as ApiFailure).message); }
    finally { lock.current = false; setCreating(false); }
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {creatable && can("staff", "create") && (
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Create {ROLE_LABEL[creatable]}</h2>
          <form className="grid" onSubmit={create} noValidate>
            <div className="field"><label htmlFor="cn">Full name</label>
              <input id="cn" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} required /></div>
            <div className="field"><label htmlFor="ce">Email</label>
              <input id="ce" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></div>
            <div className="field"><label htmlFor="cp">Temporary password</label>
              <input id="cp" type="text" autoComplete="off" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
              <span className="hint">8-11 characters with a letter, number and special character. They must change it at first login.</span></div>
            <div className="field full"><button className="btn" disabled={creating}>{creating ? "Creating..." : `Create ${ROLE_LABEL[creatable]}`}</button></div>
          </form>
        </section>
      )}

      {msg && <div className="alert ok" role="status">{msg}</div>}
      {err && <div className="alert error" role="alert">{err}</div>}

      <section className="card" style={{ overflowX: "auto" }}>
        <h2 style={{ marginTop: 0 }}>Team</h2>
        {rows === null ? <p role="status">Loading...</p> : rows.length === 0 ? <p>No staff yet.</p> : (
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 560 }}>
            <thead><tr style={{ textAlign: "left" }}><th>Name</th><th>Role</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} style={{ borderTop: "1px solid var(--border)" }}>
                  <td><div>{r.full_name}</div><div className="hint">{r.email}</div></td>
                  <td>{ROLE_LABEL[r.staff_role]}</td>
                  <td>{r.status === "pending" ? (r.staff_role === "clerk" ? "Pending reporting manager" : "Pending Super Admin") : r.status}</td>
                  <td style={{ display: "flex", gap: 8, flexWrap: "wrap", padding: "8px 0" }}>
                    {r.can.approve && <>
                      <button className="btn" disabled={busyId === r.id} onClick={() => void act(r, "approve")}>Approve</button>
                      <button className="btn secondary" disabled={busyId === r.id} onClick={() => {
                        const note = window.prompt("Reason for rejection");
                        if (note?.trim()) void act(r, "reject", { note: note.trim() });
                      }}>Reject</button>
                    </>}
                    {r.can.permissions && r.status === "active" && <button className="btn secondary" onClick={() => setEditing(r)}>Rights</button>}
                    {r.can.block && r.status === "active" && <button className="btn secondary" disabled={busyId === r.id}
                      onClick={() => { if (window.confirm(`Block ${r.email}?`)) void act(r, "block"); }}>Block</button>}
                    {r.can.block && r.status === "blocked" && <button className="btn secondary" disabled={busyId === r.id} onClick={() => void act(r, "unblock")}>Unblock</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {editing && <PermissionsEditor user={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
