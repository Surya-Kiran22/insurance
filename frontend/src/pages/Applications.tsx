import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { errText } from "../lib/api";
import { STATUS_LABEL, statusTone } from "../lib/fields";

type Row = { application_no: string; kind: string; name: string; status: string; created_at: string; claimed: boolean };

export default function Applications() {
  const { authed, me } = useAuth();
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [kind, setKind] = useState("");
  const [q, setQ] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true); setErr("");
    const p = new URLSearchParams({ page: String(page) });
    if (status) p.set("status", status); if (kind) p.set("kind", kind); if (q.trim()) p.set("q", q.trim());
    try { const r = await authed<{ rows: Row[]; total: number }>(`/api/apps?${p}`); setRows(r.rows); setTotal(r.total); }
    catch (e) { setErr(errText(e)); }
    finally { setLoading(false); }
  }, [authed, page, status, kind, q]);
  useEffect(() => { const t = setTimeout(() => void load(), 250); return () => clearTimeout(t); }, [load]);

  const pages = Math.max(1, Math.ceil(total / 25));
  return (
    <>
      <h1>Applications</h1>
      <p className="dash-sub">{me?.role === "clerk" ? "Open a waiting application to claim and check it." : "Applications at your stage show full details; others show number, name and status only."}</p>
      <div className="filters">
        <input aria-label="Search" placeholder="Search number or name" value={q} onChange={(e) => { setPage(1); setQ(e.target.value); }} />
        <select aria-label="Status" value={status} onChange={(e) => { setPage(1); setStatus(e.target.value); }}>
          <option value="">All statuses</option>{Object.entries(STATUS_LABEL).filter(([k]) => !["DRAFT", "SUBMITTED"].includes(k)).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <select aria-label="Type" value={kind} onChange={(e) => { setPage(1); setKind(e.target.value); }}>
          <option value="">Agents and customers</option><option value="agent">Agents</option><option value="customer">Customers</option>
        </select>
      </div>
      {err && <div className="alert error" role="alert">{err}</div>}
      <div className="tablewrap"><table className="kv wide"><thead><tr><th>Application</th><th>Name</th><th>Type</th><th>Status</th><th>Received</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.application_no}>
              <td><Link className="mono" to={`/dashboard/applications/${r.application_no}`}>{r.application_no}</Link>{r.claimed && <span className="tag">in review</span>}</td>
              <td>{r.name}</td><td>{r.kind}</td>
              <td><span className={`chip ${statusTone(r.status)}`}>{STATUS_LABEL[r.status] ?? r.status}</span></td>
              <td>{new Date(r.created_at).toLocaleDateString("en-IN")}</td>
            </tr>
          ))}
          {!rows.length && !loading && <tr><td colSpan={5}>No applications found.</td></tr>}
        </tbody></table></div>
      <div className="pager">
        <button className="btn secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
        <span>Page {page} of {pages} ({total} total)</span>
        <button className="btn secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
      </div>
    </>
  );
}
