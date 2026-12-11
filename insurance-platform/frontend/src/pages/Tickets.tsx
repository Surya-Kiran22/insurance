import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { errText } from "../lib/api";
import { AGENT_FIELDS, CUSTOMER_FIELDS, labelOf } from "../lib/fields";
import FieldInput from "../components/FieldInput";

type Ticket = { id: number; application_no: string; reason: string; status: string; editable_fields: string[]; manager_note: string | null; user_rejection_reason: string | null; applicant: string; kind: "agent" | "customer"; created_at: string };

export default function Tickets() {
  const { me, authed } = useAuth();
  const [rows, setRows] = useState<Ticket[]>([]);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [sel, setSel] = useState<{ t: Ticket; mode: "approve" | "reject" | "edit" } | null>(null);
  const [pick, setPick] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => authed<{ tickets: Ticket[] }>("/api/tickets").then((r) => setRows(r.tickets)).catch((e) => setErr(errText(e))), [authed]);
  useEffect(() => { void load(); }, [load]);

  async function open(t: Ticket, mode: "approve" | "reject" | "edit") {
    setSel({ t, mode }); setPick([]); setNote(""); setEdits({}); setErr("");
    if (mode === "edit") {
      try { setValues((await authed<{ values: Record<string, string> }>(`/api/tickets/${t.id}/fields`)).values); } catch (e) { setErr(errText(e)); }
    }
  }
  async function send() {
    if (!sel) return;
    setBusy(true); setErr("");
    try {
      const { t, mode } = sel;
      const body = mode === "approve" ? { fields: pick, note: note || undefined } : mode === "reject" ? { note } : { changes: edits };
      await authed(`/api/tickets/${t.id}/${mode}`, { method: "POST", body: JSON.stringify(body) });
      setMsg(mode === "edit" ? "Changes sent to the applicant for review." : "Done."); setSel(null); await load();
    } catch (e) { setErr(errText(e)); }
    finally { setBusy(false); }
  }
  const isManager = me?.role === "manager" || me?.role === "super_admin";

  return (
    <>
      <h1>Edit tickets</h1>
      <p className="dash-sub">{isManager ? "Approve a ticket and choose exactly which fields the supervisor may edit." : "Raise tickets from an application. After the manager approves, edit only the allowed fields."}</p>
      {err && <div className="alert error" role="alert">{err}</div>}
      {msg && <div className="alert ok" role="status">{msg}</div>}
      <div className="tablewrap"><table className="kv wide"><thead><tr><th>#</th><th>Application</th><th>Reason</th><th>Status</th><th /></tr></thead><tbody>
        {rows.map((t) => (
          <tr key={t.id}>
            <td>{t.id}</td>
            <td><Link className="mono" to={`/dashboard/applications/${t.application_no}`}>{t.application_no}</Link><br />{t.applicant}</td>
            <td>{t.reason}{t.manager_note && <><br /><em>Manager: {t.manager_note}</em></>}{t.user_rejection_reason && <><br /><span className="err">Applicant rejected: {t.user_rejection_reason}</span></>}
              {t.editable_fields?.length > 0 && <><br /><span className="hint">Editable: {t.editable_fields.map(labelOf).join(", ")}</span></>}</td>
            <td><span className={`chip ${t.status === "open" ? "wait" : t.status === "rejected" ? "bad" : "ok"}`}>{t.status}</span></td>
            <td>
              {isManager && t.status === "open" && <><button className="btn" onClick={() => void open(t, "approve")}>Approve</button> <button className="btn secondary" onClick={() => void open(t, "reject")}>Reject</button></>}
              {me?.role === "supervisor" && t.status === "approved" && <button className="btn" onClick={() => void open(t, "edit")}>Edit fields</button>}
            </td>
          </tr>))}
        {!rows.length && <tr><td colSpan={5}>No tickets.</td></tr>}
      </tbody></table></div>

      {sel && (
        <div className="modal" role="dialog" aria-modal="true"><div className="modal-box">
          <h2 style={{ marginTop: 0 }}>{sel.mode === "approve" ? "Which fields may be edited?" : sel.mode === "reject" ? "Reject ticket" : "Edit allowed fields"}</h2>
          {sel.mode === "approve" && <div className="checks">{(sel.t.kind === "agent" ? AGENT_FIELDS : CUSTOMER_FIELDS).map((k) => (
            <label key={k}><input type="checkbox" checked={pick.includes(k)} onChange={() => setPick((s) => s.includes(k) ? s.filter((x) => x !== k) : [...s, k])} /> {labelOf(k)}</label>))}</div>}
          {sel.mode === "edit" && (
            <div className="grid one">{sel.t.editable_fields.map((k) => {
              const val = edits[k] ?? values[k] ?? "";
              return <div className="field" key={k}><label>{labelOf(k)}</label><FieldInput name={k} value={val} onChange={(v) => setEdits((s) => ({ ...s, [k]: v }))} /></div>;
            })}</div>)}
          {sel.mode !== "edit" && <textarea rows={2} maxLength={200} placeholder={sel.mode === "reject" ? "Reason" : "Note (optional)"} value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note" />}
          <div className="actions">
            <button className="btn" disabled={busy || (sel.mode === "approve" && !pick.length) || (sel.mode === "reject" && note.trim().length < 3) || (sel.mode === "edit" && !Object.keys(edits).length)} onClick={() => void send()}>Confirm</button>
            <button className="btn secondary" onClick={() => setSel(null)}>Cancel</button></div>
        </div></div>
      )}
    </>
  );
}
