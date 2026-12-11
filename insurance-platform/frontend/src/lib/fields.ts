// Field labels and input kinds, shared by the applicant portal, clerk screen and tickets.
export type InputKind = "text" | "textarea" | "date" | "time" | "select" | "bool" | "list" | "secret";

export const FIELDS: Record<string, { label: string; kind: InputKind; options?: Array<[string, string]> }> = {
  title: { label: "Title", kind: "select", options: ["Mr", "Mrs", "Ms", "Dr", "Other"].map((t) => [t, t]) },
  first_name: { label: "First name", kind: "text" },
  last_name: { label: "Last name", kind: "text" },
  dob: { label: "Date of birth", kind: "date" },
  mobile: { label: "Mobile", kind: "text" },
  address: { label: "Address", kind: "textarea" },
  pincode: { label: "Pincode", kind: "text" },
  state: { label: "State", kind: "text" },
  district: { label: "District", kind: "text" },
  city: { label: "City", kind: "text" },
  place: { label: "Place", kind: "text" },
  available_for_call: { label: "Available for call", kind: "bool" },
  call_preference: { label: "Call preference", kind: "select", options: [["day_time", "Only day time"], ["holidays", "Only holidays"], ["online", "Only online mode"], ["mobile_whatsapp", "Only through mobile or WhatsApp"]] },
  call_date: { label: "Call date", kind: "date" },
  call_time: { label: "Call time", kind: "time" },
  bio: { label: "Bio", kind: "textarea" },
  experience: { label: "Industry experience", kind: "textarea" },
  available_for_work: { label: "Available for work", kind: "bool" },
  work_mode: { label: "Work mode", kind: "select", options: [["full_time", "Full time"], ["part_time", "Part time"], ["holidays", "Only holidays"], ["online", "Only online mode"], ["call_whatsapp", "Only via mobile call or WhatsApp"]] },
  education_qualification: { label: "Qualification", kind: "text" },
  education_roll_no: { label: "Roll number", kind: "text" },
  associations: { label: "Associations", kind: "list" },
  companies: { label: "Companies", kind: "list" },
  achievements: { label: "Achievements", kind: "list" },
  bank_proof_type: { label: "Bank proof type", kind: "select", options: [["cancelled_cheque", "Cancelled cheque"], ["passbook", "Passbook (first page)"], ["bank_statement", "Bank statement"]] },
  account_type: { label: "Account type", kind: "select", options: [["SB", "Savings (SB)"], ["Current", "Current"]] },
  ifsc: { label: "IFSC", kind: "text" },
  bank_name: { label: "Bank", kind: "text" },
  branch_name: { label: "Branch", kind: "text" },
  // Sensitive numbers: only the applicant types a new value; staff never see or enter them.
  pan: { label: "PAN", kind: "secret" },
  aadhaar: { label: "Aadhaar", kind: "secret" },
  account_number: { label: "Account number", kind: "secret" },
};
export const SENSITIVE_FIELDS = ["pan", "aadhaar", "account_number"];

export const DOC_LABELS: Record<string, string> = {
  aadhaar: "Aadhaar photo", pan: "PAN photo", bank_proof: "Bank proof", education: "Education document",
  profile_pic: "Profile picture", signature: "Signature", bio_file: "Bio (uploaded)", experience_file: "Experience (uploaded)",
};

export const COMMON = ["title", "first_name", "last_name", "dob", "mobile", "address", "pincode", "state", "district", "city", "place"];
export const CUSTOMER_FIELDS = [...COMMON, "available_for_call", "call_preference", "call_date", "call_time"];
export const AGENT_FIELDS = [
  ...COMMON, "bio", "experience", "available_for_work", "work_mode", "education_qualification", "education_roll_no",
  "associations", "companies", "achievements", "bank_proof_type", "account_type", "ifsc", "bank_name", "branch_name",
];
// What a clerk may flag, or open for the applicant to correct (edit tickets use AGENT_FIELDS only).
export const FLAGGABLE_AGENT = [...AGENT_FIELDS, ...SENSITIVE_FIELDS];

export const labelOf = (key: string) => nameOf(key);

export const STATUS_LABEL: Record<string, string> = {
  CLERK_VERIFICATION_PENDING: "Waiting for document check", CHANGES_REQUESTED: "Corrections needed", L1_PENDING: "Waiting for supervisor",
  L2_PENDING: "Waiting for manager", APPROVED: "Approved", REJECTED: "Rejected", BLOCKED: "Blocked", KYC_PENDING: "KYC pending",
  USER_REVIEW_PENDING: "Changes waiting for your review", SUBMITTED: "Submitted", DRAFT: "Draft",
};
export const statusTone = (s: string) => (s === "APPROVED" ? "ok" : s === "REJECTED" || s === "BLOCKED" ? "bad" : "wait");

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// 1990-08-15 -> 15-Aug-1990
export function fmtDate(v: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  return m ? `${m[3]}-${MONTHS[Number(m[2]) - 1] ?? m[2]}-${m[1]}` : v;
}
export function showValue(key: string, v: unknown): string {
  if (v === null || v === undefined || v === "") return "-";
  if (FIELDS[key]?.kind === "date" && typeof v === "string") return fmtDate(v);
  if (typeof v === "string" && v.startsWith("[") && FIELDS[key]?.kind === "list") { try { return (JSON.parse(v) as string[]).join(", "); } catch { return v; } }
  if (typeof v === "boolean") return v ? "Yes" : "No";
  const f = FIELDS[key];
  if (f?.options) return f.options.find(([val]) => val === v)?.[1] ?? String(v);
  if (Array.isArray(v)) return v.join(", ") || "-";
  return String(v);
}

// Read-only items shown beside the editable ones.
export const EXTRA_LABELS: Record<string, string> = {
  email: "Email", pan: "PAN", aadhaar: "Aadhaar", account_number: "Account number", account_type: "Account type", ifsc: "IFSC",
  bank_name: "Bank", branch_name: "Branch", bank_proof_type: "Bank proof type", associations: "Associations", companies: "Companies", achievements: "Achievements",
};
export const DISPLAY_ORDER = [
  "title", "first_name", "last_name", "dob", "mobile", "email", "address", "pincode", "state", "district", "city", "place",
  "available_for_call", "call_preference", "call_date", "call_time", "pan", "aadhaar", "associations", "companies", "achievements",
  "education_qualification", "education_roll_no", "bio", "experience", "available_for_work", "work_mode",
  "bank_proof_type", "account_type", "account_number", "ifsc", "bank_name", "branch_name",
];
export const nameOf = (key: string) => (key.startsWith("doc:") ? DOC_LABELS[key.slice(4)] ?? key : FIELDS[key]?.label ?? EXTRA_LABELS[key] ?? key.replace(/_/g, " "));
