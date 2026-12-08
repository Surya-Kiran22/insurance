import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../lib/auth";
import { errText } from "../lib/api";

type Item = { id: string; title: string | null; body: string | null; video_id: string | null; status: string; admin_status: string; ever_enabled: boolean; manager: { email: string; full_name: string | null } | null };

function Section({ type, label }: { type: "offers" | "videos"; label: string }) {
  const { me, authed } = useAuth();
  const [items, setItems] = useState<Item[]>([]);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const isSA = me?.role === "super_admin";
  const isMgr = me?.role === "manager";
  const load = useCallback(() => authed<{ items: Item[] }>(`/api/content/${type}`).then((r) => setItems(r.items)).catch((e) => setErr(errText(e))), [authed, type]);
  useEffect(() => { void load(); }, [load]);
  async function call(path: string, method: string, body?: unknown) {
    setBusy(true); setErr("");
    try { await authed(`/api/content/${type}${path}`, { method, body: body ? JSON.stringify(body) : undefined }); await load(); return true; }
    catch (e) { setErr(errText(e)); return false; }
    finally { setBusy(false); }
  }
  async function add(e: React.FormEvent) {
    e.preventDefault();
    const body = type === "offers" ? { title: title || undefined, body: text } : { title: title || undefined, url: text };
    if (await call("", "POST", body)) { setTitle(""); setText(""); }
  }
  return (
    <section>
      <h2 className="dash-h2">{label}</h2>
      {err && <div className="alert error" role="alert">{err}</div>}
      {isMgr && (
        <form onSubmit={add} className="grid one">
          <div className="field"><label>Title (optional)</label><input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} /></div>
          <div className="field"><label>{type === "offers" ? "Offer text" : "YouTube link"}</label>
            {type === "offers" ? <textarea rows={3} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} required /> : <input value={text} onChange={(e) => setText(e.target.value)} placeholder="https://www.youtube.com/watch?v=..." required />}</div>
          <button className="btn" disabled={busy}>Add (saved as pending)</button>
        </form>)}
      <div className="tablewrap"><table className="kv wide"><thead><tr><th>Item</th>{isSA && <th>Manager</th>}<th>Manager status</th><th>Super Admin</th><th /></tr></thead><tbody>
        {items.map((i) => (
          <tr key={i.id}>
            <td>{i.title && <strong>{i.title}<br /></strong>}{i.body ?? (i.video_id && <span className="mono">youtube:{i.video_id}</span>)}</td>
            {isSA && <td>{i.manager?.full_name ?? i.manager?.email}</td>}
            <td><span className={`chip ${i.status === "enabled" ? "ok" : "wait"}`}>{i.status}</span></td>
            <td><span className={`chip ${i.admin_status === "approved" ? "ok" : i.admin_status === "rejected" ? "bad" : "wait"}`}>{i.admin_status}</span></td>
            <td className="actions">
              {isMgr && i.status !== "enabled" && <button className="btn secondary" disabled={busy} onClick={() => void call(`/${i.id}/status`, "POST", { to: "enabled" })}>Enable</button>}
              {isMgr && i.status === "enabled" && <button className="btn secondary" disabled={busy} onClick={() => void call(`/${i.id}/status`, "POST", { to: "disabled" })}>Disable</button>}
              {isMgr && !i.ever_enabled && i.status === "pending" && <button className="btn danger" disabled={busy} onClick={() => { if (confirm("Delete this item?")) void call(`/${i.id}`, "DELETE"); }}>Delete</button>}
              {isSA && <>
                <button className="btn" disabled={busy} onClick={() => void call(`/${i.id}/review`, "POST", { decision: "approved" })}>Approve</button>
                <button className="btn secondary" disabled={busy} onClick={() => void call(`/${i.id}/review`, "POST", { decision: "pending" })}>Keep pending</button>
                <button className="btn danger" disabled={busy} onClick={() => void call(`/${i.id}/review`, "POST", { decision: "rejected" })}>Reject</button></>}
            </td>
          </tr>))}
        {!items.length && <tr><td colSpan={5}>Nothing yet.</td></tr>}
      </tbody></table></div>
    </section>
  );
}

export default function Content() {
  const { can, me } = useAuth();
  return (
    <>
      <h1>Site content</h1>
      <p className="dash-sub">Offers appear in the box on the right of the home page and videos in the box at the bottom, once enabled by the manager and approved by a Super Admin. Enabled items cannot be deleted; disable them instead.</p>
      {(me?.role === "super_admin" || can("offers", "view")) && <Section type="offers" label="Offers" />}
      {(me?.role === "super_admin" || can("videos", "view")) && <Section type="videos" label="Videos" />}
    </>
  );
}
