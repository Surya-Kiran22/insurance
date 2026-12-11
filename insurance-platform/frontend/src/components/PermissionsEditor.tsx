import { useEffect, useRef, useState } from "react";
import { ApiFailure } from "../lib/api";
import { useAuth } from "../lib/auth";
import { ACTIONS, MODULES } from "../lib/permissions";

type Props = { user: { id: string; full_name: string | null; email: string }; onClose: () => void };
type Grant = { module: string; action: string; expires_at: string | null };

export default function PermissionsEditor({ user, onClose }: Props) {
  const { me, authed, can } = useAuth();
  const [on, setOn] = useState<Set<string>>(new Set());
  const [expiry, setExpiry] = useState(""); // YYYY-MM-DD, Super Admin only
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const lock = useRef(false);

  useEffect(() => {
    authed<{ permissions: Grant[] }>(`/api/staff/${user.id}/permissions`)
      .then((r) => setOn(new Set(r.permissions.map((p) => `${p.module}:${p.action}`))))
      .catch((e) => setErr((e as ApiFailure).message))
      .finally(() => setLoading(false));
  }, [authed, user.id]);

  const toggle = (k: string) => setOn((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });

  async function save() {
    if (lock.current) return;
    lock.current = true; setSaving(true); setErr("");
    try {
      const expiresAt = me?.role === "super_admin" && expiry ? new Date(`${expiry}T23:59:59`).toISOString() : null;
      const permissions = [...on].map((k) => {
        const [module, action] = k.split(":");
        return { module, action, expiresAt };
      });
      await authed(`/api/staff/${user.id}/permissions`, { method: "PUT", body: JSON.stringify({ permissions }) });
      onClose();
    } catch (e) { setErr((e as ApiFailure).message); }
    finally { lock.current = false; setSaving(false); }
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="pe-title" className="card" style={{ border: "2px solid var(--primary)" }}>
      <h2 id="pe-title" style={{ marginTop: 0 }}>Rights for {user.full_name ?? user.email}</h2>
      {err && <div className="alert error" role="alert">{err}</div>}
      {loading ? <p role="status">Loading...</p> : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ borderCollapse: "collapse", minWidth: 480 }}>
            <thead><tr><th style={{ textAlign: "left" }}>Module</th>{ACTIONS.map((a) => <th key={a}>{a}</th>)}</tr></thead>
            <tbody>
              {MODULES.map((m) => (
                <tr key={m} style={{ borderTop: "1px solid var(--border)" }}>
                  <td>{m}</td>
                  {ACTIONS.map((a) => {
                    const k = `${m}:${a}`;
                    const allowed = can(m, a); // you can only grant what you hold
                    return (
                      <td key={a} style={{ textAlign: "center" }}>
                        <input type="checkbox" aria-label={`${m} ${a}`} checked={on.has(k)} disabled={!allowed && !on.has(k)}
                          onChange={() => toggle(k)} style={{ minHeight: 24, width: 24 }} />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {me?.role === "super_admin" && (
        <div className="field" style={{ marginTop: 12, maxWidth: 260 }}>
          <label htmlFor="exp">Temporary rights: expire on (optional)</label>
          <input id="exp" type="date" min={new Date().toISOString().slice(0, 10)} value={expiry} onChange={(e) => setExpiry(e.target.value)} />
          <span className="hint">Applies to every right you save here. Leave empty for permanent.</span>
        </div>
      )}
      <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
        <button className="btn" onClick={() => void save()} disabled={saving || loading}>{saving ? "Saving..." : "Save rights"}</button>
        <button className="btn secondary" onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}
