import { DateField, TimeField } from "../components/DateTimeFields";
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, errText } from "../lib/api";
import PersonalFields, { emptyPersonal, passwordErrors, useEmailCheck, type Personal } from "../components/PersonalFields";
import { CALL_OPTIONS } from "../lib/catalog";

type Form = Personal & { availableForCall: "YES" | "NO"; callPreference: string; callDate: string; callTime: string; consent: boolean };
const empty: Form = { ...emptyPersonal, availableForCall: "NO", callPreference: "", callDate: "", callTime: "", consent: false };

export default function CustomerRegister() {
  const [f, setF] = useState<Form>(empty);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const submitting = useRef(false);
  const emailState = useEmailCheck(f.email);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((s) => ({ ...s, [k]: v }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting.current) return;
    setError("");
    if (passwordErrors(f.password).length || f.password !== f.confirmPassword) return setError("Please fix the password errors.");
    if (emailState === "taken") return setError("This email is already registered.");
    if (!f.state) return setError("Enter a valid pincode so we can fill your location.");
    submitting.current = true; setBusy(true);
    try {
      const r = await api<{ applicationNo: string }>("/api/register/customer", {
        method: "POST",
        body: JSON.stringify({ ...f, callPreference: f.callPreference || undefined, callDate: f.callDate || undefined, callTime: f.callTime || undefined }),
      }, 0);
      setDone(r.applicationNo);
    } catch (err) { setError(errText(err)); }
    finally { submitting.current = false; setBusy(false); }
  }

  if (done) {
    return (
      <div className="card" style={{ maxWidth: 560, margin: "24px auto" }}>
        <h1 style={{ marginTop: 0 }}>Registration received</h1>
        <div className="alert ok">Your application number is <strong>{done}</strong>. Keep it for reference.</div>
        <p>We sent a link to <strong>{f.email}</strong>. Open it to verify your email, then <Link to="/login">sign in</Link> to follow your application.</p>
      </div>
    );
  }

  return (
    <div className="card">
      <h1 style={{ marginTop: 0 }}>Customer registration</h1>
      {error && <div className="alert error" role="alert">{error}</div>}
      <form className="grid" onSubmit={submit} noValidate>
        <PersonalFields f={f} set={set} setMany={(p) => setF((s) => ({ ...s, ...p }))} emailState={emailState} />
        <div className="field"><label htmlFor="afc">Available for call</label>
          <select id="afc" value={f.availableForCall} onChange={(e) => set("availableForCall", e.target.value as "YES" | "NO")}>
            <option value="NO">No</option><option value="YES">Yes</option></select></div>
        {f.availableForCall === "YES" && (<>
          <div className="field"><label htmlFor="cp">Call preference</label>
            <select id="cp" value={f.callPreference} onChange={(e) => set("callPreference", e.target.value)}>
              <option value="">Select</option>{CALL_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
          <div className="field"><label htmlFor="cd">Date</label>
            <DateField id="cd" min={new Date().toISOString().slice(0, 10)} value={f.callDate} onChange={(v) => set("callDate", v)} /></div>
          <div className="field"><label htmlFor="ct">Time</label>
            <TimeField id="ct" value={f.callTime} onChange={(v) => set("callTime", v)} /></div>
        </>)}
        <div className="field full"><label>
          <input type="checkbox" checked={f.consent} onChange={(e) => set("consent", e.target.checked)} />{" "}
          I agree to the <Link to="/privacy" target="_blank">privacy policy</Link> and consent to my data being processed for this registration.</label></div>
        <div className="field full"><button className="btn" disabled={busy || !f.consent}>{busy ? "Submitting..." : "Submit"}</button></div>
      </form>
    </div>
  );
}
