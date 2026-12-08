import { useState } from "react";
import { ApiFailure } from "../lib/api";
import { useAuth } from "../lib/auth";

function problems(p: string): string[] {
  const out: string[] = [];
  if (p.length < 8 || p.length > 11) out.push("8-11 characters");
  if (!/[A-Za-z]/.test(p)) out.push("a letter");
  if (!/\d/.test(p)) out.push("a number");
  if (!/[^A-Za-z0-9]/.test(p)) out.push("a special character");
  return out;
}

export default function ChangePassword() {
  const { authed, refreshMe, logout } = useAuth();
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const bad = pw ? problems(pw) : [];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || bad.length || pw !== pw2) return;
    setBusy(true); setErr("");
    try {
      await authed("/api/auth/change-password", { method: "POST", body: JSON.stringify({ newPassword: pw }) });
      await refreshMe();
    } catch (e2) {
      setErr((e2 as ApiFailure).message);
    } finally { setBusy(false); }
  }

  return (
    <div className="card" style={{ maxWidth: 440, margin: "32px auto" }}>
      <h1 style={{ marginTop: 0 }}>Set a new password</h1>
      <p className="hint">Your account was created with a temporary password. Choose your own to continue.</p>
      {err && <div className="alert error" role="alert">{err}</div>}
      <form className="grid" onSubmit={submit} noValidate>
        <div className="field full">
          <label htmlFor="np">New password</label>
          <input id="np" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} aria-invalid={bad.length > 0} />
          {bad.length > 0 && <span className="err">Needs: {bad.join(", ")}</span>}
        </div>
        <div className="field full">
          <label htmlFor="np2">Confirm password</label>
          <input id="np2" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} aria-invalid={pw2 !== "" && pw !== pw2} />
          {pw2 !== "" && pw !== pw2 && <span className="err">Passwords do not match</span>}
        </div>
        <button className="btn full" disabled={busy || !pw || bad.length > 0 || pw !== pw2}>{busy ? "Saving..." : "Save password"}</button>
        <button type="button" className="btn secondary full" onClick={() => void logout()}>Sign out</button>
      </form>
    </div>
  );
}
