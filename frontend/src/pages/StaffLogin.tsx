import { useEffect, useRef, useState } from "react";
import { Navigate } from "react-router-dom";
import { ApiFailure } from "../lib/api";
import { useAuth } from "../lib/auth";

type Stage =
  | { name: "creds" }
  | { name: "setup"; ticket: string; secret: string; uri: string }
  | { name: "verify"; ticket: string };

export default function StaffLogin() {
  const { me, loading, login, mfaSetup, mfaEnable, mfaVerify } = useAuth();
  const [stage, setStage] = useState<Stage>({ name: "creds" });
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [notice] = useState(() => {
    const r = sessionStorage.getItem("ins_logout_reason");
    sessionStorage.removeItem("ins_logout_reason");
    return r === "idle" ? "You were signed out after 15 minutes of inactivity." : "";
  });

  useEffect(() => {
    document.title = "Staff Login";
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex, nofollow";
    document.head.appendChild(meta);
    return () => { document.head.removeChild(meta); };
  }, []);

  if (!loading && me) return <Navigate to="/dashboard" replace />;

  async function run(fn: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setErr("");
    try { await fn(); }
    catch (e) {
      const f = e as ApiFailure;
      setErr(f.ref ? `${f.message} (ref ${f.ref})` : f.message || "Something went wrong");
    } finally { lock.current = false; setBusy(false); }
  }

  const submitCreds = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const r = await login(email.trim(), pw);
      setPw("");
      if (r.step === "mfa_setup") {
        const s = await mfaSetup(r.ticket);
        setStage({ name: "setup", ticket: r.ticket, ...s });
      } else if (r.step === "mfa_required") setStage({ name: "verify", ticket: r.ticket });
    });
  };

  const submitCode = (e: React.FormEvent) => {
    e.preventDefault();
    if (stage.name === "creds") return;
    const s = stage;
    void run(async () => {
      if (s.name === "setup") await mfaEnable(s.ticket, code);
      else await mfaVerify(s.ticket, code);
    });
  };

  return (
    <div className="card" style={{ maxWidth: 440, margin: "24px auto" }}>
      <h1 style={{ marginTop: 0 }}>Staff login</h1>
      {notice && <div className="alert ok" role="status">{notice}</div>}
      {err && <div className="alert error" role="alert">{err}</div>}

      {stage.name === "creds" && (
        <form className="grid" onSubmit={submitCreds} aria-label="Staff login">
          <div className="field full">
            <label htmlFor="sid">Email</label>
            <input id="sid" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          <div className="field full">
            <label htmlFor="spw">Password</label>
            <input id="spw" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} required />
          </div>
          <button className="btn full" disabled={busy}>{busy ? "Signing in..." : "Sign in"}</button>
        </form>
      )}

      {stage.name !== "creds" && (
        <form className="grid" onSubmit={submitCode} aria-label="Two-step verification">
          {stage.name === "setup" ? (
            <div className="field full">
              <p>
                Two-step verification is required for your role. In an authenticator app (Google Authenticator, Microsoft
                Authenticator, Authy), add an account using <strong>manual entry</strong> and this key:
              </p>
              <code style={{ wordBreak: "break-all", background: "#f1f5f9", padding: 8, borderRadius: 8 }}>{stage.secret}</code>
              <p className="hint">Then enter the 6-digit code it shows. Keep the key private.</p>
            </div>
          ) : (
            <p className="field full">Enter the 6-digit code from your authenticator app.</p>
          )}
          <div className="field full">
            <label htmlFor="otp">6-digit code</label>
            <input id="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} required />
          </div>
          <button className="btn full" disabled={busy || code.length !== 6}>{busy ? "Verifying..." : "Verify"}</button>
          <button type="button" className="btn secondary full" onClick={() => { setStage({ name: "creds" }); setCode(""); setErr(""); }}>
            Start over
          </button>
        </form>
      )}
    </div>
  );
}
