import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../lib/auth";
import { errText } from "../lib/api";

type H = {
  db: { ok: boolean; ms: number }; email: { queued: number; sending: number; failed: number; sentLast24h: number; dailyLimit: number };
  pendingStaffApprovals: number; openPrivacyRequests: number; failedLoginsLast24h: number; maintenance: boolean;
  server: { uptimeSeconds: number; memoryMb: number; node: string };
};
type Req = { id: number; type: string; status: string; created_at: string; user: { email: string; full_name: string | null } | null };

export default function Health() {
  const { authed } = useAuth();
  const [h, setH] = useState<H | null>(null);
  const [reqs, setReqs] = useState<Req[]>([]);
  const [chain, setChain] = useState("");
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    try { setH(await authed<H>("/api/admin/health")); setReqs((await authed<{ requests: Req[] }>("/api/admin/data-requests")).requests); } catch (e) { setErr(errText(e)); }
  }, [authed]);
  useEffect(() => { void load(); const t = setInterval(() => void load(), 30_000); return () => clearInterval(t); }, [load]);

  async function maint(on: boolean) {
    if (on && !confirm("Pause public sign-ups and applicant logins? Staff can still sign in.")) return;
    try { await authed("/api/admin/maintenance", { method: "PUT", body: JSON.stringify({ on }) }); await load(); } catch (e) { setErr(errText(e)); }
  }
  async function verify() {
    setChain("Checking...");
    try { const r = await authed<{ checked: number; tamperedRows: number[] }>("/api/admin/audit-verify"); setChain(r.tamperedRows.length ? `PROBLEM: ${r.tamperedRows.length} entries do not match (first: #${r.tamperedRows[0]}).` : `OK: the latest ${r.checked} audit entries are intact.`); }
    catch (e) { setChain(errText(e)); }
  }
  return (
    <>
      <h1>System health</h1>
      {err && <div className="alert error" role="alert">{err}</div>}
      {h && (<>
        <section className="cmd"><h3>Status</h3><div className="cmd-row">
          <span className={`chip ${h.db.ok ? "ok" : "bad"}`}>Database {h.db.ok ? `OK (${h.db.ms} ms)` : "DOWN"}</span>
          <span className={`chip ${h.email.failed ? "bad" : "ok"}`}>Email: {h.email.queued} queued, {h.email.failed} failed</span>
          <span className={`chip ${h.email.sentLast24h > h.email.dailyLimit * 0.8 ? "wait" : "ok"}`}>Sent 24h: {h.email.sentLast24h}/{h.email.dailyLimit}</span>
          <span className={`chip ${h.maintenance ? "wait" : "ok"}`}>{h.maintenance ? "Maintenance ON" : "Site live"}</span></div></section>
        <table className="kv"><tbody>
          <tr><th>Staff awaiting approval</th><td>{h.pendingStaffApprovals}</td></tr>
          <tr><th>Open privacy requests</th><td>{h.openPrivacyRequests}</td></tr>
          <tr><th>Failed logins (24h)</th><td>{h.failedLoginsLast24h}</td></tr>
          <tr><th>Server</th><td className="mono">up {Math.round(h.server.uptimeSeconds / 60)} min, {h.server.memoryMb} MB, node {h.server.node}</td></tr>
        </tbody></table>
        <div className="actions">
          <button className="btn secondary" onClick={() => void maint(!h.maintenance)}>{h.maintenance ? "Turn maintenance off" : "Turn maintenance on"}</button>
          <button className="btn secondary" onClick={() => void verify()}>Verify audit log integrity</button></div>
        {chain && <div className="alert wait" role="status">{chain}</div>}
      </>)}
      <h2 className="dash-h2">Privacy requests</h2>
      <div className="tablewrap"><table className="kv wide"><thead><tr><th>Person</th><th>Type</th><th>Status</th><th>Received</th><th /></tr></thead><tbody>
        {reqs.map((r) => <tr key={r.id}><td>{r.user?.full_name ?? r.user?.email}</td><td>{r.type}</td><td>{r.status}</td><td>{new Date(r.created_at).toLocaleDateString("en-IN")}</td>
          <td>{r.status === "open" && <button className="btn secondary" onClick={() => void authed(`/api/admin/data-requests/${r.id}/done`, { method: "POST" }).then(load)}>Mark done</button>}</td></tr>)}
        {!reqs.length && <tr><td colSpan={5}>None.</td></tr>}
      </tbody></table></div>
    </>
  );
}
