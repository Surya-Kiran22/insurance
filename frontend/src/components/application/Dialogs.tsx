import { useState } from "react";
import { labelOf } from "../../lib/fields";
import type { Asking, HoldTo } from "./types";

export function FlagDialog({ field, busy, onAdd, onCancel }: { field: string; busy: boolean; onAdd: (message: string) => void; onCancel: () => void }) {
  const [msg, setMsg] = useState("");
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Flag a problem"><div className="modal-box">
      <h2 style={{ marginTop: 0 }}>What is wrong with {labelOf(field)}?</h2>
      <textarea rows={3} maxLength={200} value={msg} onChange={(e) => setMsg(e.target.value)} aria-label="Describe the problem" />
      <div className="actions">
        <button className="btn" disabled={busy || msg.trim().length < 3} onClick={() => onAdd(msg.trim())}>Add flag</button>
        <button className="btn secondary" onClick={onCancel}>Cancel</button></div>
    </div></div>
  );
}

const TITLES: Record<Exclude<Asking, "">, string> = { reject: "Reject application", ticket: "Raise an edit ticket", edit: "Allow the applicant to edit", hold: "Hold, block or restore" };

export type ConfirmPayload = { kind: Exclude<Asking, "">; reason: string; fields: string[]; hold: HoldTo };

export function ActionDialog({ kind, busy, editable, has, initialHold, onConfirm, onCancel }: {
  kind: Exclude<Asking, "">; busy: boolean; editable: string[]; has: (a: string) => boolean; initialHold: HoldTo;
  onConfirm: (p: ConfirmPayload) => void; onCancel: () => void;
}) {
  const [reason, setReason] = useState("");
  const [pick, setPick] = useState<string[]>([]);
  const [hold, setHold] = useState<HoldTo>(initialHold);
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Confirm action"><div className="modal-box">
      <h2 style={{ marginTop: 0 }}>{TITLES[kind]}</h2>
      {kind === "edit" && <div className="checks">{editable.map((k) => (
        <label key={k}><input type="checkbox" checked={pick.includes(k)} onChange={() => setPick((s) => s.includes(k) ? s.filter((x) => x !== k) : [...s, k])} /> {labelOf(k)}</label>))}</div>}
      {kind === "hold" && (
        <select value={hold} onChange={(e) => setHold(e.target.value as HoldTo)} aria-label="Choose">
          {has("hold_kyc") && <option value="KYC_PENDING">Hold: KYC pending</option>}{has("block") && <option value="BLOCKED">Block</option>}{has("restore") && <option value="RESTORE">Restore</option>}</select>)}
      <textarea rows={3} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason" placeholder="Reason" />
      <div className="actions">
        <button className="btn" disabled={busy || reason.trim().length < 5 || (kind === "edit" && !pick.length)} onClick={() => onConfirm({ kind, reason: reason.trim(), fields: pick, hold })}>Confirm</button>
        <button className="btn secondary" onClick={onCancel}>Cancel</button></div>
    </div></div>
  );
}
