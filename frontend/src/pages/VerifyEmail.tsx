import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, errText } from "../lib/api";

export default function VerifyEmail() {
  const [q] = useSearchParams();
  const [state, setState] = useState<"working" | "ok" | "bad">("working");
  const [msg, setMsg] = useState("");
  useEffect(() => {
    const token = q.get("token");
    if (!token) { setState("bad"); setMsg("This link is incomplete."); return; }
    api("/api/auth/verify-email", { method: "POST", body: JSON.stringify({ token }) }, 0)
      .then(() => setState("ok")).catch((e) => { setState("bad"); setMsg(errText(e)); });
  }, [q]);
  return (
    <div className="card" style={{ maxWidth: 480, margin: "24px auto" }}>
      <h1 style={{ marginTop: 0 }}>Email verification</h1>
      {state === "working" && <p role="status">Verifying...</p>}
      {state === "ok" && <><div className="alert ok">Your email is verified.</div><Link className="btn" to="/login">Sign in</Link></>}
      {state === "bad" && <><div className="alert error" role="alert">{msg}</div><Link className="btn" to="/login">Go to sign in</Link></>}
    </div>
  );
}
