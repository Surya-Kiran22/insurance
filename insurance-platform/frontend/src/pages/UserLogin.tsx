import { useRef, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { api, errText, ApiFailure } from "../lib/api";
import { useAuth } from "../lib/auth";

export default function UserLogin() {
  const { me, userLogin } = useAuth();
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [info, setInfo] = useState(() => {
    const r = sessionStorage.getItem("ins_logout_reason"); sessionStorage.removeItem("ins_logout_reason");
    return r === "idle" ? "You were signed out after a period of inactivity." : "";
  });
  const [unverified, setUnverified] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  if (me) return <Navigate to={me.kind === "staff" ? "/dashboard" : "/account"} replace />;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    lock.current = true; setBusy(true); setErr(""); setInfo(""); setUnverified(false);
    try { await userLogin(email.trim(), pw); }
    catch (x) { setErr(errText(x)); setUnverified((x as ApiFailure).code === "ERR_AUTH_020"); }
    finally { lock.current = false; setBusy(false); }
  }
  async function resend() {
    await api("/api/auth/resend-verification", { method: "POST", body: JSON.stringify({ email }) }).catch(() => undefined);
    setInfo("If that address has an unverified account, we sent a new link."); setErr(""); setUnverified(false);
  }
  return (
    <div className="card" style={{ maxWidth: 420, margin: "24px auto" }}>
      <h1 style={{ marginTop: 0 }}>Sign in</h1>
      <p className="hint">For customers and agents who have registered.</p>
      {info && <div className="alert ok" role="status">{info}</div>}
      {err && <div className="alert error" role="alert">{err}</div>}
      {unverified && <p><button type="button" className="btn secondary" onClick={() => void resend()}>Resend verification email</button></p>}
      <form onSubmit={submit} className="grid one">
        <div className="field"><label htmlFor="e">Email</label><input id="e" type="email" value={email} onChange={(x) => setEmail(x.target.value)} autoComplete="username" required /></div>
        <div className="field"><label htmlFor="p">Password</label><input id="p" type="password" value={pw} onChange={(x) => setPw(x.target.value)} autoComplete="current-password" required /></div>
        <button className="btn" disabled={busy}>{busy ? "Signing in..." : "Sign in"}</button>
      </form>
      <p>New here? <Link to="/register/customer">Customer</Link> or <Link to="/register/agent">Agent</Link> registration.</p>
    </div>
  );
}
