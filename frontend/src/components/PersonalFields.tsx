import { DateField } from "./DateTimeFields";
import { useEffect, useState } from "react";
import { api, type ApiFailure } from "../lib/api";

export type Personal = {
  title: string; firstName: string; lastName: string; dob: string; mobile: string; email: string;
  password: string; confirmPassword: string; address: string; pincode: string;
  state: string; district: string; city: string; place: string;
};
export const emptyPersonal: Personal = {
  title: "Mr", firstName: "", lastName: "", dob: "", mobile: "", email: "", password: "", confirmPassword: "",
  address: "", pincode: "", state: "", district: "", city: "", place: "",
};

export function passwordErrors(p: string): string[] {
  const out: string[] = [];
  if (p.length < 8 || p.length > 11) out.push("8-11 characters");
  if (!/[A-Za-z]/.test(p)) out.push("a letter");
  if (!/\d/.test(p)) out.push("a number");
  if (!/[^A-Za-z0-9]/.test(p)) out.push("a special character");
  return out;
}

export type EmailState = "idle" | "checking" | "ok" | "taken";

// The shared personal block (title ... place), used by the customer and agent forms.
export default function PersonalFields({ f, set, setMany, emailState }: {
  f: Personal;
  set: <K extends keyof Personal>(k: K, v: Personal[K]) => void;
  setMany: (p: Partial<Personal>) => void;
  emailState: EmailState;
}) {
  const [places, setPlaces] = useState<string[]>([]);
  const [pinMsg, setPinMsg] = useState("");

  useEffect(() => {
    if (!/^\d{6}$/.test(f.pincode)) { setPinMsg(""); return; }
    let cancelled = false;
    setPinMsg("Looking up pincode...");
    api<{ state: string; district: string; city: string; places: string[] }>(`/api/lookup/pincode/${f.pincode}`)
      .then((d) => {
        if (cancelled) return;
        setPlaces(d.places);
        setMany({ state: d.state, district: d.district, city: d.city, place: d.places.includes(f.place) ? f.place : d.places[0] ?? "" });
        setPinMsg("");
      })
      .catch((e: ApiFailure) => { if (!cancelled) { setPinMsg(e.message); setPlaces([]); } });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.pincode]);

  const pwErr = f.password ? passwordErrors(f.password) : [];
  const mismatch = f.confirmPassword !== "" && f.confirmPassword !== f.password;
  const placeList = places.length ? places : f.place ? [f.place] : [];

  return (
    <>
      <div className="field">
        <label htmlFor="title">Title</label>
        <select id="title" value={f.title} onChange={(e) => set("title", e.target.value)}>
          {["Mr", "Mrs", "Ms", "Dr", "Other"].map((t) => <option key={t}>{t}</option>)}
        </select>
      </div>
      <div className="field"><label htmlFor="fn">First name</label>
        <input id="fn" value={f.firstName} onChange={(e) => set("firstName", e.target.value)} autoComplete="given-name" required /></div>
      <div className="field"><label htmlFor="ln">Last name</label>
        <input id="ln" value={f.lastName} onChange={(e) => set("lastName", e.target.value)} autoComplete="family-name" required /></div>
      <div className="field"><label htmlFor="dob">Date of birth</label>
        <DateField id="dob" value={f.dob} max={new Date().toISOString().slice(0, 10)} onChange={(v) => set("dob", v)} required /></div>
      <div className="field"><label htmlFor="mob">Mobile (10 digits)</label>
        <input id="mob" inputMode="numeric" maxLength={10} value={f.mobile} onChange={(e) => set("mobile", e.target.value.replace(/\D/g, ""))} autoComplete="tel-national" required /></div>
      <div className="field"><label htmlFor="em">Email</label>
        <input id="em" type="email" value={f.email} onChange={(e) => set("email", e.target.value)} autoComplete="email" aria-invalid={emailState === "taken"} required />
        {emailState === "checking" && <span className="hint">Checking...</span>}
        {emailState === "ok" && <span className="ok-text">Email is available</span>}
        {emailState === "taken" && <span className="err">Email already registered</span>}</div>
      <div className="field"><label htmlFor="pw">Password</label>
        <input id="pw" type="password" value={f.password} onChange={(e) => set("password", e.target.value)} autoComplete="new-password" aria-invalid={pwErr.length > 0} required />
        {pwErr.length > 0 ? <span className="err">Needs: {pwErr.join(", ")}</span> : <span className="hint">8-11 characters with a letter, number and special character</span>}</div>
      <div className="field"><label htmlFor="cpw">Confirm password</label>
        <input id="cpw" type="password" value={f.confirmPassword} onChange={(e) => set("confirmPassword", e.target.value)} autoComplete="new-password" aria-invalid={mismatch} required />
        {mismatch && <span className="err">Passwords do not match</span>}</div>
      <div className="field full"><label htmlFor="ad">Address</label>
        <textarea id="ad" rows={2} value={f.address} onChange={(e) => set("address", e.target.value)} autoComplete="street-address" required /></div>
      <div className="field"><label htmlFor="pin">Pincode</label>
        <input id="pin" inputMode="numeric" maxLength={6} value={f.pincode} onChange={(e) => set("pincode", e.target.value.replace(/\D/g, ""))} autoComplete="postal-code" required />
        {pinMsg && <span className="hint">{pinMsg}</span>}</div>
      <div className="field"><label htmlFor="st">State</label><input id="st" value={f.state} readOnly /></div>
      <div className="field"><label htmlFor="di">District</label><input id="di" value={f.district} readOnly /></div>
      <div className="field"><label htmlFor="ci">City</label><input id="ci" value={f.city} readOnly /></div>
      <div className="field"><label htmlFor="pl">Place</label>
        <select id="pl" value={f.place} onChange={(e) => set("place", e.target.value)} disabled={!placeList.length}>
          {placeList.map((p) => <option key={p}>{p}</option>)}
        </select></div>
    </>
  );
}

// Debounced availability check.
export function useEmailCheck(email: string): EmailState {
  const [s, setS] = useState<EmailState>("idle");
  useEffect(() => {
    if (!/^\S+@\S+\.\S+$/.test(email)) { setS("idle"); return; }
    setS("checking");
    const t = setTimeout(async () => {
      try {
        const r = await api<{ available: boolean }>(`/api/register/email-available?email=${encodeURIComponent(email)}`);
        setS(r.available ? "ok" : "taken");
      } catch { setS("idle"); }
    }, 500);
    return () => clearTimeout(t);
  }, [email]);
  return s;
}
