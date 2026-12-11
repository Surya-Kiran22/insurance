import { useEffect, useState } from "react";
import { labelOf } from "../lib/fields";

type Flag = { id: number; field: string; message: string; resolved: boolean };

// Bubble that sits right beside the item the clerk marked. It cannot be closed: it goes away only when the item is fixed.
export function FlagCallout({ message }: { message: string }) {
  return (
    <div className="flag-pop" role="alert">
      <strong>Please correct this</strong>
      <span>{message}</span>
    </div>
  );
}

// Pop-up on arrival listing everything to fix. Closing it leaves a pill at the corner that stays (and pulses) until all items are fixed.
export function FlagsPopup({ flags, onFix }: { flags: Flag[]; onFix: (field: string) => void }) {
  const open = flags.filter((f) => !f.resolved);
  const [shown, setShown] = useState(true);
  useEffect(() => { if (open.length === 0) setShown(false); }, [open.length]);
  if (open.length === 0) return null;
  return (
    <>
      {shown && (
        <div className="modal" role="alertdialog" aria-modal="true" aria-label="Items to correct">
          <div className="modal-box">
            <h2 style={{ marginTop: 0 }}>{open.length === 1 ? "1 item needs your correction" : `${open.length} items need your correction`}</h2>
            <p className="hint">Our team found a difference between what you entered and your documents.</p>
            <ul className="flag-list">{open.map((f) => (
              <li key={f.id}><strong>{labelOf(f.field)}</strong>: {f.message} <button type="button" className="linklike" onClick={() => { setShown(false); onFix(f.field); }}>Fix now</button></li>))}</ul>
            <div className="actions"><button className="btn" onClick={() => { setShown(false); onFix(open[0].field); }}>Start correcting</button></div>
          </div>
        </div>
      )}
      {!shown && (
        <button type="button" className="flag-pill" onClick={() => setShown(true)} aria-label="Show items that need correction">
          ⚠ {open.length} to correct
        </button>
      )}
    </>
  );
}
