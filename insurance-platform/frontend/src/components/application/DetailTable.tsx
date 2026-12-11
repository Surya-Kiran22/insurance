import type { ReactNode } from "react";
import { DISPLAY_ORDER, DOC_LABELS, labelOf, showValue } from "../../lib/fields";
import type { Detail, Doc, Flag } from "./types";

export function FieldTable({ d, editable, flagOf, flagBtn }: { d: Detail; editable: string[]; flagOf: (k: string) => Flag | undefined; flagBtn: (k: string) => ReactNode }) {
  const keys = DISPLAY_ORDER.filter((k) => d.fields && k in d.fields && d.fields[k] !== null && d.fields[k] !== "");
  return (
    <table className="kv"><tbody>
      {keys.map((k) => (
        <tr key={k} className={flagOf(k) ? "flagged" : ""}><th scope="row">{labelOf(k)}</th>
          <td>{showValue(k, d.fields![k])}{flagOf(k) && <span className="err"> — {flagOf(k)!.message}</span>} {editable.includes(k) && flagBtn(k)}</td></tr>
      ))}
    </tbody></table>
  );
}

export function DocumentGrid({ docs, flagOf, flagBtn, onView }: { docs: Doc[]; flagOf: (k: string) => Flag | undefined; flagBtn: (k: string) => ReactNode; onView: (d: Doc) => void }) {
  return (
    <div className="docgrid">{docs.map((x) => (
      <div key={x.id} className="docitem">
        <strong>{DOC_LABELS[x.doc_type] ?? x.doc_type}</strong>
        {x.verified && <span className="chip ok">verified</span>}
        {flagOf(`doc:${x.doc_type}`) && <span className="err">{flagOf(`doc:${x.doc_type}`)!.message}</span>}
        <div><button className="btn secondary" onClick={() => onView(x)}>View</button> {flagBtn(`doc:${x.doc_type}`)}</div>
      </div>))}</div>
  );
}
