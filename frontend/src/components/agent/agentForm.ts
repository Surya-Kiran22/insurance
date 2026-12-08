import { emptyPersonal, passwordErrors, type Personal } from "../PersonalFields";

export type Form = Personal & {
  panNumber: string; aadhaarNumber: string; associations: string[]; companies: string[]; achievements: string[];
  bio: string; experience: string; availableForWork: "YES" | "NO"; workMode: string;
  educationQualification: string; educationRollNo: string;
  bankProofType: string; accountType: "SB" | "Current"; accountNumber: string; ifsc: string; bankName: string; branchName: string;
  consent: boolean;
};

export const emptyForm: Form = {
  ...emptyPersonal, panNumber: "", aadhaarNumber: "", associations: [], companies: [], achievements: [], bio: "", experience: "",
  availableForWork: "NO", workMode: "", educationQualification: "", educationRollNo: "",
  bankProofType: "", accountType: "SB", accountNumber: "", ifsc: "", bankName: "", branchName: "", consent: false,
};

export type SectionProps = {
  f: Form;
  set: <K extends keyof Form>(k: K, v: Form[K]) => void;
  draftId: string;
  got: (docType: string) => boolean;
  marked: (docType: string) => () => void;
};

const KEY = "ins_agent_draft_v1";

// Draft saved on this device; passwords and consent are never stored.
export function loadDraft(): { draftId: string; f: Form } {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (d?.draftId) return { draftId: d.draftId, f: { ...emptyForm, ...d.f, password: "", confirmPassword: "", consent: false } };
  } catch { /* ignore */ }
  return { draftId: crypto.randomUUID(), f: emptyForm };
}
export function saveDraft(draftId: string, f: Form) {
  try { const { password, confirmPassword, consent, ...safe } = f; localStorage.setItem(KEY, JSON.stringify({ draftId, f: safe })); } catch { /* storage blocked */ }
}
export function clearDraft() { try { localStorage.removeItem(KEY); } catch { /* ignore */ } }

type Check = { f: Form; got: (t: string) => boolean; useBioFile: boolean; useExpFile: boolean; emailTaken: boolean };

// Returns the first problem found, or "" when the form can be sent.
export function firstProblem({ f, got, useBioFile, useExpFile, emailTaken }: Check): string {
  if (passwordErrors(f.password).length || f.password !== f.confirmPassword) return "Please fix the password errors.";
  if (emailTaken) return "This email is already registered.";
  if (!f.state) return "Enter a valid pincode so we can fill your location.";
  if (!f.associations.length) return "Choose at least one association.";
  const need: Array<[boolean, string]> = [
    [!!f.aadhaarNumber && f.aadhaarNumber.length !== 12, "Aadhaar number must be 12 digits, or leave it empty."],
    [!!f.panNumber && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(f.panNumber), "PAN must look like ABCDE1234F, or leave it empty."],
    [!f.accountNumber && !!(f.ifsc || f.bankName || f.branchName || f.bankProofType || got("bank_proof")), "Enter the account number, or clear the other bank details."],
    [!!f.accountNumber && !/^\d{9,18}$/.test(f.accountNumber), "Account number must be 9-18 digits."],
    [!!f.accountNumber && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(f.ifsc), "Enter a valid IFSC code for this account."],
    [!!f.accountNumber && !f.bankProofType, "Choose the bank proof type."],
    [!!f.accountNumber && !got("bank_proof"), "Upload your bank proof."],
    [!(useBioFile ? got("bio_file") : f.bio.trim().length >= 100), "Write your bio (at least 100 characters) or upload it."],
    [!(useExpFile ? got("experience_file") : f.experience.trim().length >= 100), "Describe your industry experience (at least 100 characters) or upload it."],
    [!got("education"), "Upload your education document."],
    [!got("profile_pic"), "Add your profile picture."], [!got("signature"), "Upload your signature."],
  ];
  return need.find(([bad]) => bad)?.[1] ?? "";
}
