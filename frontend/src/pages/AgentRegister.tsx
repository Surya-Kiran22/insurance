import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, errText } from "../lib/api";
import PersonalFields, { useEmailCheck } from "../components/PersonalFields";
import { useCatalog } from "../lib/catalog";
import { clearDraft, firstProblem, loadDraft, saveDraft, type Form } from "../components/agent/agentForm";
import { AboutSection, BankSection, EducationSection, IdentitySection, InsuranceSection } from "../components/agent/AgentSections";

export default function AgentRegister() {
  const [initial] = useState(loadDraft);
  const [f, setF] = useState<Form>(initial.f);
  const draftId = initial.draftId;
  const [docs, setDocs] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [useBioFile, setUseBioFile] = useState(false);
  const [useExpFile, setUseExpFile] = useState(false);
  const submitting = useRef(false);
  const cat = useCatalog();
  const emailState = useEmailCheck(f.email);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((s) => ({ ...s, [k]: v }));
  const setMany = (p: Partial<Form>) => setF((s) => ({ ...s, ...p }));

  // Autosave (never the passwords) so a refresh or dropped connection loses nothing.
  useEffect(() => {
    const t = setTimeout(() => saveDraft(draftId, f), 600);
    return () => clearTimeout(t);
  }, [f, draftId]);

  // Which documents are already uploaded for this draft.
  useEffect(() => {
    api<{ documents: Array<{ doc_type: string }> }>(`/api/uploads/draft/${draftId}`)
      .then((r) => setDocs(new Set(r.documents.map((d) => d.doc_type)))).catch(() => undefined);
  }, [draftId]);
  const got = (t: string) => docs.has(t);
  const marked = (t: string) => () => setDocs((s) => new Set(s).add(t));
  const common = { f, set, draftId, got, marked };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting.current) return;
    setError("");
    const problem = firstProblem({ f, got, useBioFile, useExpFile, emailTaken: emailState === "taken" });
    if (problem) return setError(problem);
    submitting.current = true; setBusy(true);
    try {
      const body = {
        ...f, draftId, panNumber: f.panNumber || undefined, aadhaarNumber: f.aadhaarNumber || undefined,
        bio: useBioFile ? undefined : f.bio.trim(), experience: useExpFile ? undefined : f.experience.trim(), workMode: f.workMode || undefined,
      };
      const r = await api<{ applicationNo: string }>("/api/register/agent", { method: "POST", body: JSON.stringify(body) }, 0);
      clearDraft();
      setDone(r.applicationNo);
    } catch (err) { setError(errText(err)); window.scrollTo({ top: 0, behavior: "smooth" }); }
    finally { submitting.current = false; setBusy(false); }
  }

  if (done) {
    return (
      <div className="card" style={{ maxWidth: 560, margin: "24px auto" }}>
        <h1 style={{ marginTop: 0 }}>Application received</h1>
        <div className="alert ok">Your application number is <strong>{done}</strong>. Keep it for reference.</div>
        <p>We sent a link to <strong>{f.email}</strong>. Open it to verify your email, then <Link to="/login">sign in</Link> to follow your application.</p>
      </div>
    );
  }

  return (
    <div className="card">
      <h1 style={{ marginTop: 0 }}>Agent registration</h1>
      <p className="hint">Your entries are saved on this device as you type (not your password).</p>
      {error && <div className="alert error" role="alert">{error}</div>}
      <form className="grid" onSubmit={submit} noValidate>
        <h2 className="full sec">Personal details</h2>
        <PersonalFields f={f} set={set} setMany={setMany} emailState={emailState} />
        <IdentitySection {...common} />
        <InsuranceSection f={f} setF={setF} cat={cat} />
        <EducationSection {...common} cat={cat} />
        <AboutSection {...common} useBioFile={useBioFile} setUseBioFile={setUseBioFile} useExpFile={useExpFile} setUseExpFile={setUseExpFile} />
        <BankSection {...common} setMany={setMany} cat={cat} />

        <div className="field full"><label>
          <input type="checkbox" checked={f.consent} onChange={(e) => set("consent", e.target.checked)} />{" "}
          I agree to the <Link to="/privacy" target="_blank">privacy policy</Link> and consent to my identity and bank documents being processed to verify this application.</label></div>
        <div className="field full"><button className="btn" disabled={busy || !f.consent}>{busy ? "Submitting..." : "Submit application"}</button></div>
      </form>
    </div>
  );
}
