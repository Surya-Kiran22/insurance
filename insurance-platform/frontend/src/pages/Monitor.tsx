import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { errText } from "../lib/api";
import { STATUS_LABEL, statusTone } from "../lib/fields";

type Kind = "agent" | "customer";
type Data = {
  waitingForApplicant: Array<{ application_no: string; kind: Kind; name: string; since: string; openFlags: number }>;
  rejectedChanges: Array<{ ticket_id: number; application_no: string; kind: Kind; name: string; reason: string; at: string }>;
  resubmitted: Array<{ application_no: string; kind: Kind; name: string; status: string; at: string }>;
};

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const days = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));

export default function Monitor() {
  const { authed } = useAuth();
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(() => authed<Data>("/api/apps/monitor").then(setD).catch((e) => setErr(errText(e))), [authed]);
  useEffect(() => { void load(); const t = setInterval(() => void load(), 60_000); return () => clearInterval(t); }, [load]);

  if (!d) return <>{err ? <div className="alert error" role="alert">{err}</div> : <p role="status">Loading...</p>}</>;
  const link = (no: string) => <Link to={`/dashboard/applications/${no}`}>{no}</Link>;

  return (
    <>
      <h1>Corrections monitor</h1>
      <p className="dash-sub">Follow each correction from the clerk's mark, to the applicant's fix, back to the clerk. Refreshes every minute.</p>
      {err && <div className="alert error" role="alert">{err}</div>}

      <h2 className="dash-h2">Applicant rejected our changes ({d.rejectedChanges.length})</h2>
      <p className="hint">The supervisor must correct the details and send them again from <Link to="/dashboard/tickets">Tickets</Link>.</p>
      {d.rejectedChanges.length === 0 ? <p className="hint">None right now.</p> : (
        <table className="kv"><thead><tr><th>Application</th><th>Name</th><th>Applicant's reason</th><th>When</th></tr></thead><tbody>
          {d.rejectedChanges.map((r) => <tr key={r.ticket_id}><td className="mono">{link(r.application_no)}</td><td>{r.name}</td><td>{r.reason}</td><td>{when(r.at)}</td></tr>)}
        </tbody></table>)}

      <h2 className="dash-h2">Waiting for the applicant to correct ({d.waitingForApplicant.length})</h2>
      {d.waitingForApplicant.length === 0 ? <p className="hint">None right now.</p> : (
        <table className="kv"><thead><tr><th>Application</th><th>Name</th><th>Items still open</th><th>Waiting</th></tr></thead><tbody>
          {d.waitingForApplicant.map((r) => <tr key={r.application_no}><td className="mono">{link(r.application_no)}</td><td>{r.name}</td><td>{r.openFlags}</td>
            <td>{days(r.since) === 0 ? "Today" : `${days(r.since)} day${days(r.since) === 1 ? "" : "s"}`} (since {when(r.since)})</td></tr>)}
        </tbody></table>)}

      <h2 className="dash-h2">Corrected and sent back, last 14 days ({d.resubmitted.length})</h2>
      {d.resubmitted.length === 0 ? <p className="hint">None in this period.</p> : (
        <table className="kv"><thead><tr><th>Application</th><th>Name</th><th>Now</th><th>Sent back</th></tr></thead><tbody>
          {d.resubmitted.map((r) => <tr key={r.application_no}><td className="mono">{link(r.application_no)}</td><td>{r.name}</td>
            <td><span className={`chip ${statusTone(r.status)}`}>{STATUS_LABEL[r.status] ?? r.status}</span></td><td>{when(r.at)}</td></tr>)}
        </tbody></table>)}
    </>
  );
}
