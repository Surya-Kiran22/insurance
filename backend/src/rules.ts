// Pure business rules. NO imports, so they run (and are tested) without installing anything.

export const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const MOBILE_RE = /^[6-9]\d{9}$/;
export const PIN_RE = /^\d{6}$/;
export const APP_NO_RE = /^(AGT|CUS)-\d{4}-\d{6}$/;

// ---------- Aadhaar checksum (Verhoeff) ----------
const D = [
  [0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],
  [5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0],
];
const P = [
  [0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],
  [9,4,5,3,1,2,6,8,7,0],[4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8],
];
export function verhoeff(num: string): boolean {
  if (!/^\d{12}$/.test(num)) return false;
  let c = 0;
  num.split("").reverse().map(Number).forEach((n, i) => { c = D[c][P[i % 8][n]]; });
  return c === 0;
}

// ---------- Application status machine ----------
export const TRANSITIONS: Record<string, string[]> = {
  DRAFT: ["SUBMITTED"],
  SUBMITTED: ["CLERK_VERIFICATION_PENDING"],
  CLERK_VERIFICATION_PENDING: ["L1_PENDING", "L2_PENDING", "CHANGES_REQUESTED", "REJECTED", "BLOCKED"],
  CHANGES_REQUESTED: ["CLERK_VERIFICATION_PENDING", "REJECTED", "BLOCKED"],
  L1_PENDING: ["L2_PENDING", "CHANGES_REQUESTED", "KYC_PENDING", "REJECTED", "BLOCKED"],
  L2_PENDING: ["APPROVED", "CHANGES_REQUESTED", "KYC_PENDING", "USER_REVIEW_PENDING", "REJECTED", "BLOCKED"],
  KYC_PENDING: ["L2_PENDING", "REJECTED", "BLOCKED"],
  APPROVED: ["USER_REVIEW_PENDING", "BLOCKED"],
  USER_REVIEW_PENDING: ["L2_PENDING", "APPROVED"],
  BLOCKED: ["CLERK_VERIFICATION_PENDING", "L1_PENDING", "L2_PENDING", "APPROVED", "KYC_PENDING"],
  REJECTED: [],
};
export const canTransition = (from: string, to: string) => (TRANSITIONS[from] ?? []).includes(to);

// ---------- Who may see full application data ----------
export type StaffRole = "super_admin" | "manager" | "supervisor" | "clerk";
const TERMINAL = new Set(["APPROVED", "REJECTED", "BLOCKED"]);
const CLERK_STAGE = new Set(["CLERK_VERIFICATION_PENDING", "CHANGES_REQUESTED"]);

export function canSeeFull(role: StaffRole, status: string, hasViewGrant: boolean): boolean {
  if (role === "super_admin" || hasViewGrant) return true;
  if (role === "clerk") return CLERK_STAGE.has(status);
  return !TERMINAL.has(status); // supervisor / manager
}

// Full (unmasked) PAN / Aadhaar / account numbers: Super Admin, or a clerk during verification.
export function canRevealSensitive(role: StaffRole, status: string): boolean {
  return role === "super_admin" || (role === "clerk" && CLERK_STAGE.has(status));
}

export const maskTail = (v: string | null | undefined, last4: string | null | undefined, x = "X") =>
  last4 ? `${x.repeat(Math.max((v?.length ?? 8) - 4, 4))}${last4}` : null;

// ---------- Time-boxed grants (IST calendar) ----------
export type GrantScope = "day" | "month" | "year" | "application";
export function grantExpiry(scope: GrantScope, now: Date = new Date()): Date {
  const shift = 330 * 60_000; // IST = UTC+05:30
  const t = new Date(now.getTime() + shift);
  const y = t.getUTCFullYear(), m = t.getUTCMonth(), d = t.getUTCDate();
  if (scope === "application") return new Date(now.getTime() + 30 * 24 * 3600_000);
  const next = scope === "day" ? Date.UTC(y, m, d + 1) : scope === "month" ? Date.UTC(y, m + 1, 1) : Date.UTC(y + 1, 0, 1);
  return new Date(next - shift);
}

// ---------- Editable fields and their validation ----------
export const COMMON_FIELDS = ["title", "first_name", "last_name", "dob", "mobile", "address", "pincode", "state", "district", "city", "place"] as const;
export const CUSTOMER_FIELDS = [...COMMON_FIELDS, "available_for_call", "call_preference", "call_date", "call_time"] as const;
export const AGENT_FIELDS = [
  ...COMMON_FIELDS, "bio", "experience", "available_for_work", "work_mode", "education_qualification", "education_roll_no",
  "associations", "companies", "achievements", "bank_proof_type", "account_type", "ifsc", "bank_name", "branch_name",
] as const;
// Sensitive numbers: a clerk or supervisor may flag them and open them for correction, but only the APPLICANT types the new value
// (it is stored encrypted). They are never part of an edit ticket, so no staff member ever types or sees someone's full number.
export const APPLICANT_ONLY_FIELDS = ["pan", "aadhaar", "account_number"] as const;
export const BOOL_FIELDS = new Set(["available_for_call", "available_for_work"]);
export const LIST_FIELDS = new Set(["associations", "companies", "achievements"]);
export const isApplicantOnly = (f: string) => (APPLICANT_ONLY_FIELDS as readonly string[]).includes(f);
export const DOC_TYPES = ["aadhaar", "pan", "bank_proof", "education", "profile_pic", "signature", "bio_file", "experience_file"] as const;
export type DocType = (typeof DOC_TYPES)[number];
export const PDF_OK = new Set<string>(["bank_proof", "education", "bio_file", "experience_file"]);
export const AGENT_DOCS = new Set<string>(DOC_TYPES);
export const GEO = ["pincode", "state", "district", "city", "place"];

export const TITLES = ["Mr", "Mrs", "Ms", "Dr", "Other"];
export const WORK_MODES = ["full_time", "part_time", "holidays", "online", "call_whatsapp"];
export const CALL_PREFS = ["day_time", "holidays", "online", "mobile_whatsapp"];

const NAME_RE = /^[A-Za-z][A-Za-z .'-]{0,49}$/;
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export function ageOn(dobIso: string, now = new Date()): number {
  const [y, m, d] = dobIso.split("-").map(Number);
  let age = now.getUTCFullYear() - y;
  if (now.getUTCMonth() + 1 < m || (now.getUTCMonth() + 1 === m && now.getUTCDate() < d)) age--;
  return age;
}

// A list value travels as a JSON array string.
export function parseList(v: string): string[] | null {
  try { const a = JSON.parse(v); return Array.isArray(a) && a.every((x) => typeof x === "string") ? a : null; } catch { return null; }
}
function listOf(v: string, allowed: string[], min: number, msg: string): string | null {
  const a = parseList(v);
  if (!a || a.length < min || a.length > 40 || new Set(a).size !== a.length || a.some((x) => !allowed.includes(x))) return msg;
  return null;
}

// Returns an error message, or null when valid.
export const FIELD_RULES: Record<string, (v: string) => string | null> = {
  title: (v) => (TITLES.includes(v) ? null : "Choose a title"),
  first_name: (v) => (NAME_RE.test(v) ? null : "Letters only, up to 50 characters"),
  last_name: (v) => (NAME_RE.test(v) ? null : "Letters only, up to 50 characters"),
  dob: (v) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) return "Use a valid date";
    const a = ageOn(v);
    return a >= 18 && a <= 80 ? null : "Age must be between 18 and 80";
  },
  mobile: (v) => (MOBILE_RE.test(v) ? null : "Enter a 10-digit mobile number"),
  address: (v) => (v.length >= 5 && v.length <= 300 ? null : "Address must be 5-300 characters"),
  pincode: (v) => (PIN_RE.test(v) ? null : "Enter a 6-digit pincode"),
  state: (v) => (v.length >= 1 && v.length <= 80 ? null : "Required"),
  district: (v) => (v.length >= 1 && v.length <= 80 ? null : "Required"),
  city: (v) => (v.length >= 1 && v.length <= 80 ? null : "Required"),
  place: (v) => (v.length >= 1 && v.length <= 80 ? null : "Required"),
  bio: (v) => (v.length >= 100 && v.length <= 2000 ? null : "Bio must be 100-2000 characters"),
  experience: (v) => (v.length >= 100 && v.length <= 2000 ? null : "Experience must be 100-2000 characters"),
  available_for_work: (v) => (v === "true" || v === "false" ? null : "Choose yes or no"),
  work_mode: (v) => (WORK_MODES.includes(v) ? null : "Choose a work mode"),
  education_qualification: (v) => (v.length >= 2 && v.length <= 60 ? null : "Choose a qualification"),
  education_roll_no: (v) => (/^[A-Za-z0-9\-/ ]{1,30}$/.test(v) ? null : "Invalid roll number"),
  available_for_call: (v) => (v === "true" || v === "false" ? null : "Choose yes or no"),
  call_preference: (v) => (CALL_PREFS.includes(v) ? null : "Choose a call preference"),
  call_date: (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? null : "Use a valid date"),
  call_time: (v) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? null : "Use HH:MM"),
  // agent bank / association details
  associations: (v) => listOf(v, [...ASSOCIATIONS], 1, "Choose at least one association"),
  companies: (v) => listOf(v, Object.values(COMPANIES).flat(), 0, "Choose companies from the list"),
  achievements: (v) => listOf(v, ACHIEVEMENTS, 0, "Choose achievements from the list"),
  bank_proof_type: (v) => (BANK_PROOF_TYPES.includes(v) ? null : "Choose a proof type"),
  account_type: (v) => (v === "SB" || v === "Current" ? null : "Choose SB or Current"),
  ifsc: (v) => (IFSC_RE.test(v) ? null : "Enter a valid IFSC (for example SBIN0001234)"),
  bank_name: (v) => (v.length >= 2 && v.length <= 80 ? null : "Enter the bank name"),
  branch_name: (v) => (v.length >= 2 && v.length <= 80 ? null : "Enter the branch name"),
  // applicant-only sensitive numbers
  pan: (v) => (PAN_RE.test(v) ? null : "Enter a valid PAN (for example ABCDE1234F)"),
  aadhaar: (v) => (/^[2-9][0-9]{11}$/.test(v) && verhoeff(v) ? null : "Enter a valid 12-digit Aadhaar number"),
  account_number: (v) => (/^[0-9]{9,18}$/.test(v) ? null : "Account number must be 9-18 digits"),
};

export function validateField(field: string, raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  const rule = FIELD_RULES[field];
  if (!rule) return { ok: false, error: "This field cannot be changed" };
  const value = str(raw);
  const err = rule(value);
  return err ? { ok: false, error: err } : { ok: true, value };
}

// Convert the string form back to the column type.
export const toColumn = (field: string, value: string): string | boolean | string[] =>
  BOOL_FIELDS.has(field) ? value === "true" : LIST_FIELDS.has(field) ? (parseList(value) ?? []) : value;
export const fromColumn = (v: unknown): string =>
  v === null || v === undefined ? "" : Array.isArray(v) ? JSON.stringify(v) : typeof v === "boolean" ? String(v) : String(v);

// "doc:aadhaar" style flag targets, or a plain field name.
export function validFlagTarget(kind: "agent" | "customer", target: string): boolean {
  if (target.startsWith("doc:")) return kind === "agent" && (AGENT_DOCS as Set<string>).has(target.slice(4));
  if (kind === "agent" && isApplicantOnly(target)) return true;
  return ((kind === "agent" ? AGENT_FIELDS : CUSTOMER_FIELDS) as readonly string[]).includes(target);
}
// Pincode corrections also need the dependent address fields.
export function expandAllowed(targets: string[]): string[] {
  const s = new Set(targets);
  if (s.has("pincode")) GEO.forEach((g) => s.add(g));
  return [...s];
}

// ---------- Image sharpness (variance of the Laplacian) ----------
export const BLUR_MIN: Record<string, number> = {
  aadhaar: 60, pan: 60, bank_proof: 60, education: 60, profile_pic: 40, signature: 20, bio_file: 0, experience_file: 0,
};
export function laplacianVariance(gray: ArrayLike<number>, w: number, h: number): number {
  if (w < 3 || h < 3) return 0;
  let n = 0, sum = 0, sumSq = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const lap = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - w] - gray[i + w];
      sum += lap; sumSq += lap * lap; n++;
    }
  }
  const mean = sum / n;
  return sumSq / n - mean * mean;
}

// ---------- Offers / videos ----------
export const CONTENT_TRANSITIONS: Record<string, string[]> = { pending: ["enabled"], enabled: ["disabled"], disabled: ["enabled"] };
export const canContentTransition = (from: string, to: string) => (CONTENT_TRANSITIONS[from] ?? []).includes(to);

export function parseYouTubeId(input: string): string | null {
  let u: URL;
  try { u = new URL(String(input).trim()); } catch { return null; }
  if (u.protocol !== "https:") return null;
  const host = u.hostname.toLowerCase().replace(/^(www|m)\./, "");
  let id: string | null = null;
  if (host === "youtu.be") id = u.pathname.slice(1).split("/")[0];
  else if (host === "youtube.com" || host === "music.youtube.com") {
    if (u.pathname === "/watch") id = u.searchParams.get("v");
    else { const m = u.pathname.match(/^\/(embed|shorts|live)\/([^/]+)/); if (m) id = m[2]; }
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

// ---------- Master data ----------
export const ASSOCIATIONS = ["LI", "GI", "Health", "POSP", "PLI", "MutualFund"] as const;
export const COMPANIES: Record<string, string[]> = {
  LI: ["Life Insurance Corporation of India", "HDFC Life", "SBI Life", "ICICI Prudential Life", "Max Life", "Bajaj Allianz Life", "Tata AIA Life", "Kotak Life", "Aditya Birla Sun Life", "PNB MetLife"],
  GI: ["New India Assurance", "United India Insurance", "National Insurance", "Oriental Insurance", "ICICI Lombard", "HDFC ERGO", "Bajaj Allianz General", "Tata AIG", "SBI General", "Reliance General"],
  Health: ["Star Health", "Care Health", "Niva Bupa", "Aditya Birla Health", "ManipalCigna", "HDFC ERGO Health"],
  POSP: ["ICICI Lombard", "HDFC ERGO", "Bajaj Allianz General", "Tata AIG", "SBI General", "Digit Insurance"],
  PLI: ["India Post - Postal Life Insurance"],
  MutualFund: ["SBI Mutual Fund", "HDFC Mutual Fund", "ICICI Prudential Mutual Fund", "Nippon India Mutual Fund", "Kotak Mutual Fund", "Axis Mutual Fund", "UTI Mutual Fund", "Aditya Birla Sun Life Mutual Fund"],
};
export const ACHIEVEMENTS = ["MDRT", "Court of the Table", "Top of the Table", "Chairman's Club", "Zonal Manager's Club", "Corporate Club", "Best Agent of the Year", "Other"];
export const QUALIFICATIONS = ["10th (SSC)", "12th (HSC)", "Diploma", "Graduate", "Post Graduate", "Professional (CA/CS/CMA)", "Doctorate", "Other"];
export const BANK_PROOF_TYPES = ["cancelled_cheque", "passbook", "bank_statement"];

export const companiesFor = (assoc: string[]): string[] => [...new Set(assoc.flatMap((a) => COMPANIES[a] ?? []))];
