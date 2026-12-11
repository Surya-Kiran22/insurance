import { useEffect, useMemo, useState } from "react";
import { api } from "../../lib/api";
import FileField from "../FileField";
import MultiSelect from "../MultiSelect";
import { ASSOC_LABEL, BANKS, BANK_PROOF_LABEL, WORK_OPTIONS, type Catalog } from "../../lib/catalog";
import type { Form, SectionProps } from "./agentForm";

export function IdentitySection({ f, set, draftId, got, marked }: SectionProps) {
  return (
    <>
      <h2 className="full sec">Identity <small className="hint">(optional)</small></h2>
      <div className="field"><label htmlFor="aad">Aadhaar number</label>
        <input id="aad" inputMode="numeric" maxLength={12} value={f.aadhaarNumber} onChange={(e) => set("aadhaarNumber", e.target.value.replace(/\D/g, ""))} autoComplete="off" />
        <span className="hint">Optional. Number, photo, or both</span></div>
      <FileField label="Aadhaar photo (optional)" docType="aadhaar" draftId={draftId} done={got("aadhaar")} onDone={marked("aadhaar")} hint="Clear, in focus, all four corners visible" />
      <div className="field"><label htmlFor="pan">PAN number</label>
        <input id="pan" maxLength={10} value={f.panNumber} onChange={(e) => set("panNumber", e.target.value.toUpperCase())} autoComplete="off" />
        <span className="hint">Optional. Number, photo, or both</span></div>
      <FileField label="PAN photo (optional)" docType="pan" draftId={draftId} done={got("pan")} onDone={marked("pan")} />
    </>
  );
}

type ListKey = "associations" | "companies" | "achievements";

export function InsuranceSection({ f, setF, cat }: { f: Form; setF: (fn: (s: Form) => Form) => void; cat: Catalog | null }) {
  const companyList = useMemo(() => {
    const s = new Set<string>();
    f.associations.forEach((a) => cat?.companies[a]?.forEach((c) => s.add(c)));
    return [...s];
  }, [f.associations, cat]);

  const toggle = (k: ListKey, v: string) =>
    setF((s) => {
      const next = s[k].includes(v) ? s[k].filter((x) => x !== v) : [...s[k], v];
      if (k === "associations") {
        const allowed = new Set<string>();
        next.forEach((a) => cat?.companies[a]?.forEach((c) => allowed.add(c)));
        return { ...s, associations: next, companies: s.companies.filter((c) => allowed.has(c)) };
      }
      return { ...s, [k]: next };
    });

  const pick = (legend: string, k: ListKey, items: string[], empty: string) => (
    <div className="field full"><label htmlFor={`ms-${k}`}>{legend}</label>
      <MultiSelect id={`ms-${k}`} label={legend} options={items} value={f[k]} onChange={(next) => setF((s) => ({ ...s, [k]: next }))} emptyText={empty} /></div>
  );

  return (
    <>
      <h2 className="full sec">Insurance background</h2>
      <fieldset className="field full"><legend>Associated with</legend>
        <div className="checks">{(cat?.associations ?? []).map((a) => (
          <label key={a}><input type="checkbox" checked={f.associations.includes(a)} onChange={() => toggle("associations", a)} /> {ASSOC_LABEL[a] ?? a}</label>))}</div></fieldset>
      {pick("Companies you work with", "companies", companyList, "Tick an association above to see its companies")}
      {pick("Achievements", "achievements", cat?.achievements ?? [], "No achievements available")}
    </>
  );
}

export function EducationSection({ f, set, draftId, got, marked, cat }: SectionProps & { cat: Catalog | null }) {
  return (
    <>
      <h2 className="full sec">Education</h2>
      <div className="field"><label htmlFor="edq">Qualification</label>
        <select id="edq" value={f.educationQualification} onChange={(e) => set("educationQualification", e.target.value)}>
          <option value="">Select</option>{(cat?.qualifications ?? []).map((q) => <option key={q}>{q}</option>)}</select></div>
      <div className="field"><label htmlFor="edr">Roll / registration number</label>
        <input id="edr" value={f.educationRollNo} onChange={(e) => set("educationRollNo", e.target.value)} /></div>
      <FileField label="Education document" docType="education" draftId={draftId} done={got("education")} onDone={marked("education")} hint="Photo or PDF" />
    </>
  );
}

// A text box with a 100-character minimum, or a file upload in its place.
function TextOrFile(p: SectionProps & { id: string; label: string; field: "bio" | "experience"; docType: string; asFile: boolean; setAsFile: (v: boolean) => void; uploadLabel: string }) {
  const len = p.f[p.field].trim().length;
  return (
    <div className="field full"><label htmlFor={p.id}>{p.label}</label>
      {p.asFile
        ? <FileField label={p.uploadLabel} docType={p.docType} draftId={p.draftId} done={p.got(p.docType)} onDone={p.marked(p.docType)} hint="Photo or PDF" />
        : <><textarea id={p.id} rows={4} value={p.f[p.field]} onChange={(e) => p.set(p.field, e.target.value)} />
            <span className={len >= 100 ? "ok-text" : "hint"}>{len}/100 characters minimum</span></>}
      <label className="inline"><input type="checkbox" checked={p.asFile} onChange={(e) => p.setAsFile(e.target.checked)} /> I will upload it instead</label></div>
  );
}

export function AboutSection(p: SectionProps & { useBioFile: boolean; setUseBioFile: (v: boolean) => void; useExpFile: boolean; setUseExpFile: (v: boolean) => void }) {
  const { f, set, draftId, got, marked } = p;
  return (
    <>
      <h2 className="full sec">About you</h2>
      <TextOrFile {...p} id="bio" label="Bio" field="bio" docType="bio_file" uploadLabel="Upload your bio" asFile={p.useBioFile} setAsFile={p.setUseBioFile} />
      <TextOrFile {...p} id="exp" label="Industry experience" field="experience" docType="experience_file" uploadLabel="Upload your experience" asFile={p.useExpFile} setAsFile={p.setUseExpFile} />
      <div className="field"><label htmlFor="afw">Available for work</label>
        <select id="afw" value={f.availableForWork} onChange={(e) => set("availableForWork", e.target.value as "YES" | "NO")}>
          <option value="NO">No</option><option value="YES">Yes</option></select></div>
      {f.availableForWork === "YES" && (
        <div className="field"><label htmlFor="wm">How</label>
          <select id="wm" value={f.workMode} onChange={(e) => set("workMode", e.target.value)}>
            <option value="">Select</option>{WORK_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>)}
      <FileField label="Profile picture" docType="profile_pic" selfie draftId={draftId} done={got("profile_pic")} onDone={marked("profile_pic")} hint="Face clearly visible. Upload or take a selfie." />
      <FileField label="Signature" docType="signature" draftId={draftId} done={got("signature")} onDone={marked("signature")} hint="Sign on white paper and photograph it" />
    </>
  );
}

export function BankSection({ f, set, setMany, draftId, got, marked, cat }: SectionProps & { cat: Catalog | null; setMany: (p: Partial<Form>) => void }) {
  const [ifscMsg, setIfscMsg] = useState("");
  // IFSC autofill.
  useEffect(() => {
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(f.ifsc)) { setIfscMsg(""); return; }
    let dead = false;
    setIfscMsg("Looking up IFSC...");
    api<{ bank: string; branch: string }>(`/api/lookup/ifsc/${f.ifsc}`)
      .then((d) => { if (!dead) { setMany({ bankName: d.bank, branchName: d.branch }); setIfscMsg(`${d.bank}, ${d.branch}`); } })
      .catch(() => { if (!dead) setIfscMsg("IFSC not found. Check the code, or type the bank and branch yourself."); });
    return () => { dead = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.ifsc]);

  return (
    <>
      <h2 className="full sec">Bank details <small className="hint">(optional; if you add an account number, the account type, IFSC and bank proof are needed)</small></h2>
      <div className="field"><label htmlFor="bpt">Bank proof type (needed with an account number)</label>
        <select id="bpt" value={f.bankProofType} onChange={(e) => set("bankProofType", e.target.value)}>
          <option value="">Select</option>{(cat?.bankProofTypes ?? []).map((t) => <option key={t} value={t}>{BANK_PROOF_LABEL[t] ?? t}</option>)}</select></div>
      <FileField label="Bank proof document (needed with an account number)" docType="bank_proof" draftId={draftId} done={got("bank_proof")} onDone={marked("bank_proof")} hint="Photo or PDF" />
      <div className="field"><label htmlFor="at">Account type</label>
        <select id="at" value={f.accountType} onChange={(e) => set("accountType", e.target.value as "SB" | "Current")}>
          <option value="SB">Savings (SB)</option><option value="Current">Current</option></select></div>
      <div className="field"><label htmlFor="an">Account number (optional)</label>
        <input id="an" inputMode="numeric" maxLength={18} value={f.accountNumber} onChange={(e) => set("accountNumber", e.target.value.replace(/\D/g, ""))} autoComplete="off" /></div>
      <div className="field"><label htmlFor="ifsc">IFSC (optional if no account number)</label>
        <input id="ifsc" maxLength={11} value={f.ifsc} onChange={(e) => set("ifsc", e.target.value.toUpperCase())} autoComplete="off" />
        {ifscMsg ? <span className="hint">{ifscMsg}</span> : <span className="hint">Printed on your cheque book or passbook. If you do not know it, type the bank and branch yourself.</span>}</div>
      <div className="field"><label htmlFor="bn">Bank</label>
        <input id="bn" list="banks" value={f.bankName} onChange={(e) => set("bankName", e.target.value)} />
        <datalist id="banks">{BANKS.map((b) => <option key={b} value={b} />)}</datalist></div>
      <div className="field"><label htmlFor="br">Branch</label>
        <input id="br" value={f.branchName} onChange={(e) => set("branchName", e.target.value)} /></div>
    </>
  );
}
