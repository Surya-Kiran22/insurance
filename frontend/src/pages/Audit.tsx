import { Fragment, useCallback, useEffect, useState } from "react";
import { useAuth } from "../lib/auth";
import { download, errText } from "../lib/api";

type Row = { id: number; at: string; actor: string; role: string; action: string; target: string; ip: string; old_value: string; new_value: string };
type Mode = "day" | "month" | "year" | "range";

const pad = (n: number) => String(n).padStart(2, "0");
const lastDay = (y: number, m: number) => new Date(y, m, 0).getDate();
const today = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);

export default function Audit() {
  const { authed, authedBlob, can } = useAuth();
  const t = today();
  const [mode, setMode] = useState<Mode>("day");
  const [day, setDay] = useState(t);
  const [month, setMonth] = useState(t.slice(0, 7));
  const [year, setYear] = useState(t.slice(0, 4));
  const [from, setFrom] = useState(t);
  const [to, setTo] = useState(t);
  const [action, setAction] = useState("");
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<number | null>(null);

  // Day / month / year / range are all turned into one From-To pair.
  const range = (): [string, string] => {
    if (mode === "day") return [day, day];
    if (mode === "month") { const [y, m] = month.split("-").map(Number); return [`${y}-${pad(m)}-01`, `${y}-${pad(m)}-${pad(lastDay(y, m))}`]; }
    if (mode === "year") return [`${year}-01-01`, `${year}-12-31`];
    return [from, to];
  };
  const query = useCallback(() => {
    const [f, e] = range();
    const p = new URLSearchParams({ from: f, to: e });
    if (action.trim()) p.set("action", action.trim().toLowerCase());
    return p;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, day, month, year, from, to, action]);

  const load = useCallback(async () => {
    setErr("");
    const p = query(); p.set("page", String(page));
    try { const r = await authed<{ rows: Row[]; total: number }>(`/api/audit?${p}`); setRows(r.rows); setTotal(r.total); }
    catch (e) { setErr(errText(e)); }
  }, [authed, query, page]);
  useEffect(() => { void load(); }, [load]);

  async function exp(format: "xlsx" | "docx" | "pdf", path = "/api/audit/export") {
    setErr("");
    const p = query(); p.set("format", format);
    try { const b = await authedBlob(`${path}?${p}`); download(b, `${path.includes("report") ? "registrations" : "audit-log"}-${range()[0]}-to-${range()[1]}.${format}`); }
    catch (e) { setErr(errText(e)); }
  }
  const pages = Math.max(1, Math.ceil(total / 50));
  return (
    <>
      <h1>Audit log</h1>
      <p className="dash-sub">Every sign-in, approval, change and document view. Entries cannot be edited or deleted.</p>
      <div className="filters">
        <select aria-label="Filter by" value={mode} onChange={(e) => { setMode(e.target.value as Mode); setPage(1); }}>
          <option value="day">Day</option><option value="month">Month</option><option value="year">Year</option><option value="range">Date range</option></select>
        {mode === "day" && <input type="date" aria-label="Day" value={day} max={t} onChange={(e) => { setDay(e.target.value); setPage(1); }} />}
        {mode === "month" && <input type="month" aria-label="Month" value={month} max={t.slice(0, 7)} onChange={(e) => { setMonth(e.target.value); setPage(1); }} />}
        {mode === "year" && <input type="number" aria-label="Year" min={2024} max={Number(t.slice(0, 4))} value={year} onChange={(e) => { setYear(e.target.value); setPage(1); }} />}
        {mode === "range" && <><input type="date" aria-label="From" value={from} max={t} onChange={(e) => { setFrom(e.target.value); setPage(1); }} /><input type="date" aria-label="To" value={to} max={t} onChange={(e) => { setTo(e.target.value); setPage(1); }} /></>}
        <input aria-label="Action" placeholder="Action, e.g. grant.create" value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }} />
      </div>
      {err && <div className="alert error" role="alert">{err}</div>}
      {can("audit", "export") && <div className="actions">
        <span>Export log:</span>{(["xlsx", "docx", "pdf"] as const).map((f) => <button key={f} className="btn secondary" onClick={() => void exp(f)}>{f === "xlsx" ? "Excel" : f === "docx" ? "Word" : "PDF"}</button>)}</div>}
      {can("exports", "export") && <div className="actions">
        <span>Export registrations:</span>{(["xlsx", "docx", "pdf"] as const).map((f) => <button key={f} className="btn secondary" onClick={() => void exp(f, "/api/audit/report/registrations")}>{f === "xlsx" ? "Excel" : f === "docx" ? "Word" : "PDF"}</button>)}</div>}
      <div className="tablewrap"><table className="kv wide"><thead><tr><th>When (IST)</th><th>Who</th><th>Action</th><th>Target</th><th>IP</th></tr></thead><tbody>
        {rows.map((r) => (<Fragment key={r.id}>
          <tr onClick={() => setOpen(open === r.id ? null : r.id)} style={{ cursor: "pointer" }}>
            <td className="mono">{new Date(r.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</td>
            <td>{r.actor} <span className="tag">{r.role}</span></td><td className="mono">{r.action}</td><td className="mono">{r.target || "-"}</td><td className="mono">{r.ip || "-"}</td></tr>
          {open === r.id && <tr><td colSpan={5}><pre className="json">{`Before: ${r.old_value || "-"}\nAfter:  ${r.new_value || "-"}`}</pre></td></tr>}
        </Fragment>))}
        {!rows.length && <tr><td colSpan={5}>No entries for this period.</td></tr>}
      </tbody></table></div>
      <div className="pager"><button className="btn secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page} of {pages} ({total} entries)</span><button className="btn secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button></div>
    </>
  );
}
