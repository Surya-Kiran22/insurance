import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../lib/auth";
import { errText } from "../lib/api";
import FileField from "../components/FileField";
import FieldInput from "../components/FieldInput";
import { FlagCallout, FlagsPopup } from "../components/FlagPopup";
import { DISPLAY_ORDER, FIELDS, STATUS_LABEL, labelOf, showValue, statusTone } from "../lib/fields";

type Reg = {
  application_no: string; kind: "agent" | "customer"; status: string; rejection_reason: string | null;
  fields: Record<string, unknown>; editable: string[];
  flags: Array<{ id: number; field: string; message: string; resolved: boolean }>;
  pendingChanges: Array<{ id: number; field: string; old_value: string; new_value: string }>;
  documents: string[];
};

export default function Account() {
  const { me, authed, authedUpload, logout } = useAuth();
  const [r, setR] = useState<Reg | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => authed<Reg>("/api/me/registration").then(setR).catch((e) => setErr(errText(e))), [authed]);
  useEffect(() => { void load(); }, [load]);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true); setErr(""); setMsg("");
    try { await fn(); setMsg(ok); setEdits({}); setReason(""); await load(); }
    catch (e) { setErr(errText(e)); }
    finally { setBusy(false); }
  }
  const post = (path: string, body?: unknown) => authed(path, { method: "POST", body: JSON.stringify(body ?? {}) });

  const goTo = (field: string) => {
    const el = document.getElementById(field.startsWith("doc:") ? `doc-${field.slice(4)}` : `f-${field}`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    if (el && "focus" in el) (el as HTMLElement).focus({ preventScroll: true });
  };

  if (!r) return <div className="card">{err ? <div className="alert error" role="alert">{err}</div> : <p role="status">Loading...</p>}</div>;

  // Everything opened for editing is sent, so a field the clerk flagged by mistake can be confirmed as it is.
  // Sensitive numbers are sent only when the applicant types them.
  const textKeys = r.editable.filter((k) => !k.startsWith("doc:") && k in FIELDS);
  const current = (k: string) => (FIELDS[k].kind === "list" ? JSON.stringify(r.fields[k] ?? []) : String(r.fields[k] ?? ""));
  const payload = () => Object.fromEntries(textKeys.filter((k) => FIELDS[k].kind !== "secret" || edits[k]).map((k) => [k, edits[k] ?? current(k)]));
  const flagFor = (key: string) => r.flags.find((f) => f.field === key && !f.resolved);
  const docFlags = r.flags.filter((f) => f.field.startsWith("doc:"));
  const openFlags = r.flags.filter((f) => !f.resolved);
  const keys = DISPLAY_ORDER.filter((k) => k in r.fields && r.fields[k] !== null && r.fields[k] !== "");

  return (
    <div className="card">
      <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <h1 style={{ margin: 0 }}>My application</h1>
        <button className="btn secondary" onClick={() => void logout()}>Sign out</button>
      </div>
      <p className="mono">{r.application_no} · {me?.email}</p>
      <p><span className={`chip ${statusTone(r.status)}`}>{STATUS_LABEL[r.status] ?? r.status}</span></p>
      {err && <div className="alert error" role="alert">{err}</div>}
      {msg && <div className="alert ok" role="status">{msg}</div>}

      {r.status === "REJECTED" && <div className="alert error">Your application was not approved. {r.rejection_reason ? `Reason: ${r.rejection_reason}` : ""}</div>}
      {r.status === "APPROVED" && <div className="alert ok">Your application is approved.</div>}
      {["CLERK_VERIFICATION_PENDING", "L1_PENDING", "L2_PENDING", "KYC_PENDING"].includes(r.status) && <div className="alert wait">Your application is being reviewed. We will email you if anything is needed.</div>}

      {r.status === "CHANGES_REQUESTED" && (
        <section>
          <h2>Please correct these items</h2>
          <FlagsPopup flags={r.flags} onFix={goTo} />
          <ul>{openFlags.map((f) => <li key={f.id}><strong>{labelOf(f.field)}:</strong> {f.message}</li>)}</ul>
          {docFlags.filter((f) => !f.resolved).map((f) => {
            const t = f.field.slice(4);
            return (
              <div key={f.id} id={`doc-${t}`} tabIndex={-1} className="flagged-box">
                <FlagCallout message={f.message} />
                <FileField label={labelOf(f.field)} docType={t}
                  upload={async (blob, dt) => { await authedUpload("/api/me/upload", blob, { "x-doc-type": dt }); await load(); return { id: "", mime: blob.type }; }}
                  onDone={() => undefined} />
              </div>);
          })}
          {textKeys.length > 0 ? (
            <div className="grid">
              {textKeys.map((k) => {
                const def = FIELDS[k];
                const isSecret = def.kind === "secret";
                const cur = r.fields[k];
                const val = edits[k] ?? (isSecret ? "" : def.kind === "list" ? JSON.stringify(cur ?? []) : String(cur ?? ""));
                return (
                  <div className={`field ${def.kind === "textarea" || def.kind === "list" ? "full" : ""} ${flagFor(k) ? "flagged-box" : ""}`} key={k}>
                    <label htmlFor={`f-${k}`}>{def.label}</label>
                    <FieldInput name={k} value={val} onChange={(v) => setEdits((s) => ({ ...s, [k]: v }))} />
                    {flagFor(k) && <FlagCallout message={flagFor(k)!.message} />}
                  </div>
                );
              })}
            </div>
          ) : null}
          <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
            {textKeys.length > 0 && <button className="btn" disabled={busy} onClick={() => void run(() => authed("/api/me/registration", { method: "PUT", body: JSON.stringify({ changes: payload() }) }), "Saved.")}>Save corrections</button>}
            <button className="btn" disabled={busy || openFlags.length > 0} onClick={() => void run(() => post("/api/me/submit-corrections"), "Sent back for review.")}>Send for review</button>
          </div>
          {openFlags.length > 0 && <p className="hint">Fix every marked item, then send for review.</p>}
        </section>
      )}

      {r.status === "USER_REVIEW_PENDING" && (
        <section>
          <h2>Review changes made by our team</h2>
          <table className="kv"><thead><tr><th>Item</th><th>Old</th><th>New</th></tr></thead><tbody>
            {r.pendingChanges.map((c) => <tr key={c.id}><td>{labelOf(c.field)}</td><td>{showValue(c.field, c.old_value)}</td><td><strong>{showValue(c.field, c.new_value)}</strong></td></tr>)}
          </tbody></table>
          <div style={{ display: "flex", gap: 8, margin: "12px 0", flexWrap: "wrap" }}>
            <button className="btn" disabled={busy} onClick={() => void run(() => post("/api/me/changes/accept"), "Changes accepted.")}>Accept</button>
          </div>
          <div className="field"><label htmlFor="rr">Or reject: write the reason and the correct details</label>
            <textarea id="rr" rows={3} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} /></div>
          <button className="btn secondary" disabled={busy || reason.trim().length < 5} onClick={() => void run(() => post("/api/me/changes/reject", { reason }), "Rejection sent to our team.")}>Reject changes</button>
        </section>
      )}

      <h2>Your details</h2>
      <table className="kv"><tbody>
        {keys.map((k) => <tr key={k}><th scope="row">{labelOf(k)}</th><td>{showValue(k, r.fields[k])}</td></tr>)}
      </tbody></table>

      <h2>Privacy</h2>
      <p className="hint">You can ask for a copy of your data or for deletion. Our team will contact you.</p>
      <div style={{ display: "flex", gap: 8 }}>
        <button className="btn secondary" disabled={busy} onClick={() => void run(() => post("/api/me/data-request", { type: "export" }), "Request received.")}>Request my data</button>
        <button className="btn secondary" disabled={busy} onClick={() => { if (confirm("Request deletion of your data? Records we must keep by law will be retained.")) void run(() => post("/api/me/data-request", { type: "deletion" }), "Request received."); }}>Request deletion</button>
      </div>
    </div>
  );
}
