import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { errText } from "../lib/api";
import ProtectedDoc from "../components/ProtectedDoc";
import { useClerkGuard } from "../lib/useClerkGuard";
import { CUSTOMER_FIELDS, FLAGGABLE_AGENT, STATUS_LABEL, labelOf, statusTone } from "../lib/fields";
import { ActionDialog, FlagDialog, type ConfirmPayload } from "../components/application/Dialogs";
import { DocumentGrid, FieldTable } from "../components/application/DetailTable";
import type { Asking, Detail, Doc, HoldTo } from "../components/application/types";

export default function ApplicationDetail() {
  const { appNo = "" } = useParams();
  const { me, authed } = useAuth();
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [flagField, setFlagField] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const [asking, setAsking] = useState<Asking>("");

  const report = useCallback((type: string, no: string | null) => { void authed("/api/apps/security-event", { method: "POST", body: JSON.stringify({ type, applicationNo: no }) }).catch(() => undefined); }, [authed]);
  const guard = useClerkGuard(me?.role === "clerk", appNo, report);

  const load = useCallback(() => authed<Detail>(`/api/apps/${appNo}`).then(setD).catch((e) => setErr(errText(e))), [authed, appNo]);
  useEffect(() => { void load(); }, [load]);

  async function act(path: string, body?: unknown, after?: () => void) {
    setBusy(true); setErr("");
    try { await authed(`/api/apps/${appNo}/${path}`, { method: "POST", body: JSON.stringify(body ?? {}) }); after?.(); await load(); }
    catch (e) { setErr(errText(e)); }
    finally { setBusy(false); }
  }

  if (!d) return <>{err ? <div className="alert error" role="alert">{err}</div> : <p role="status">Loading...</p>}</>;
  const has = (a: string) => d.actions.includes(a);
  const flagOf = (k: string) => d.flags?.find((f) => f.field === k && !f.resolved);
  const editable = d.kind === "agent" ? FLAGGABLE_AGENT : CUSTOMER_FIELDS;
  const clerkWorking = me?.role === "clerk" && d.claimedByMe;

  async function runAsked(p: ConfirmPayload) {
    if (p.kind === "reject") await act("reject", { reason: p.reason }, () => setAsking(""));
    else if (p.kind === "edit") await act("allow-edit", { fields: p.fields, note: p.reason }, () => setAsking(""));
    else if (p.kind === "hold") await act("hold", { to: p.hold, note: p.reason }, () => setAsking(""));
    else {
      setBusy(true);
      try { await authed("/api/tickets", { method: "POST", body: JSON.stringify({ applicationNo: appNo, reason: p.reason }) }); setAsking(""); await load(); }
      catch (e) { setErr(errText(e)); } finally { setBusy(false); }
    }
  }
  const initialHold: HoldTo = has("restore") ? "RESTORE" : has("hold_kyc") ? "KYC_PENDING" : "BLOCKED";

  function flagBtn(key: string) {
    if (!clerkWorking) return null;
    return <button type="button" className="linklike" onClick={() => setFlagField(key)}>{flagOf(key) ? "flagged" : "flag"}</button>;
  }

  return (
    <div className={guard.blurred ? "blurred" : ""}>
      <p><Link to="/dashboard/applications">Back to applications</Link></p>
      <h1>{d.name} <span className="mono">{d.application_no}</span></h1>
      <p><span className={`chip ${statusTone(d.status)}`}>{STATUS_LABEL[d.status] ?? d.status}</span></p>
      {err && <div className="alert error" role="alert">{err}</div>}
      {d.rejection_reason && <div className="alert error">Rejection reason: {d.rejection_reason}</div>}
      {guard.blurred && <div className="alert wait" role="status">Content hidden while this window is not in focus.</div>}

      {d.restricted ? (
        <div className="alert wait">Only the application number, name and status are shown for this application at your level.</div>
      ) : (
        <>
          <FieldTable d={d} editable={editable} flagOf={flagOf} flagBtn={flagBtn} />

          {d.documents && d.documents.length > 0 && (<>
            <h2 className="dash-h2">Documents</h2>
            <DocumentGrid docs={d.documents} flagOf={flagOf} flagBtn={flagBtn} onView={setDoc} />
          </>)}

          {d.flags && d.flags.length > 0 && (<>
            <h2 className="dash-h2">Flags</h2>
            <ul>{d.flags.map((f) => <li key={f.id}>{labelOf(f.field)}: {f.message} {f.resolved ? <span className="chip ok">fixed</span> : clerkWorking && <button className="linklike" onClick={() => void act(`flags/${f.id}/resolve`)}>mark fixed</button>}</li>)}</ul>
          </>)}
        </>
      )}

      <h2 className="dash-h2">Actions</h2>
      <div className="actions">
        {has("claim") && <button className="btn" disabled={busy} onClick={() => void act("claim")}>Start verification</button>}
        {has("return") && <button className="btn" disabled={busy} onClick={() => { if (confirm("Send this application back to the applicant with the flags?")) void act("return"); }}>Return to applicant</button>}
        {has("approve_l1") && <button className="btn" disabled={busy} onClick={() => void act("approve")}>Approve (1st level)</button>}
        {has("approve_l2") && <button className="btn" disabled={busy} onClick={() => void act("approve")}>Approve (2nd level)</button>}
        {has("reject") && <button className="btn danger" onClick={() => setAsking("reject")}>Reject</button>}
        {has("allow_edit") && <button className="btn secondary" onClick={() => setAsking("edit")}>Allow applicant to edit</button>}
        {has("raise_ticket") && <button className="btn secondary" onClick={() => setAsking("ticket")}>Raise edit ticket</button>}
        {(has("hold_kyc") || has("block") || has("restore")) && <button className="btn secondary" onClick={() => setAsking("hold")}>Hold / block / restore</button>}
        {d.actions.length === 0 && <span className="hint">No actions available for you on this application.</span>}
      </div>

      {has("verify") && !d.restricted && (
        <div className="cmd" style={{ marginTop: 16 }}>
          <label><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} /> I have checked every detail and document, and all the information is correct.</label>
          <p><button className="btn" disabled={busy || !sure} onClick={() => void act("verify", { confirmed: true }, () => setSure(false))}>Verified - send to supervisor</button></p>
        </div>
      )}

      {d.history.length > 0 && (<>
        <h2 className="dash-h2">History</h2>
        <ul className="hist">{d.history.map((h, i) => <li key={i}><span className="mono">{new Date(h.at).toLocaleString("en-IN")}</span> {STATUS_LABEL[h.to_status] ?? h.to_status}{h.note ? ` - ${h.note}` : ""}</li>)}</ul>
      </>)}

      {doc && <ProtectedDoc appNo={d.application_no} doc={doc} onClose={() => setDoc(null)} />}

      {flagField && (
        <FlagDialog field={flagField} busy={busy} onCancel={() => setFlagField(null)}
          onAdd={(message) => void act("flags", { field: flagField, message }, () => setFlagField(null))} />
      )}
      {asking && (
        <ActionDialog kind={asking} busy={busy} editable={editable} has={has} initialHold={initialHold}
          onConfirm={(p) => void runAsked(p)} onCancel={() => setAsking("")} />
      )}
    </div>
  );
}
