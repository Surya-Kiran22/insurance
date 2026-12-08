import { Router } from "express";
import { z } from "zod";
import rateLimit from "express-rate-limit";
import { supabase } from "../supabase.js";
import { ApiError, asyncH } from "../http.js";
import { agentSchema, customerSchema } from "../validators.js";
import { encryptData } from "../crypto.js";
import { enqueue, sendVerification } from "../email.js";
import { ACHIEVEMENTS, companiesFor } from "../rules.js";

export const register = Router();

const emailLimiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false });
const submitLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 10, standardHeaders: true, legacyHeaders: false });
const CONSENT_VERSION = "2026-11";

register.get("/email-available", emailLimiter, asyncH(async (req, res) => {
  const email = z.string().email().safeParse(String(req.query.email ?? "").toLowerCase());
  if (!email.success) throw new ApiError(400, "ERR_VALID_003", "Enter a valid email");
  const { data, error } = await supabase.rpc("email_exists", { p_email: email.data });
  if (error) throw new ApiError(503, "ERR_DB_001", "Please try again shortly");
  res.json({ available: !data });
}));

async function createAccount(email: string, password: string, kind: "customer" | "agent", fullName: string): Promise<string> {
  const { data, error } = await supabase.auth.admin.createUser({
    email, password, email_confirm: false, app_metadata: { kind },
  });
  if (error || !data.user) {
    if (error?.message?.toLowerCase().includes("already")) throw new ApiError(409, "ERR_AUTH_002", "This email is already registered");
    throw new ApiError(500, "ERR_AUTH_003", "Could not create account");
  }
  const { error: pErr } = await supabase.from("profiles").insert({
    id: data.user.id, kind, status: "active", email, full_name: fullName, must_change_password: false,
  });
  if (pErr) {
    await supabase.auth.admin.deleteUser(data.user.id);
    throw new ApiError(500, "ERR_AUTH_003", "Could not create account");
  }
  return data.user.id;
}

// Deleting the auth user cascades to the profile, registration and consent rows.
const rollback = (uid: string) => supabase.auth.admin.deleteUser(uid).catch(() => undefined);

async function finish(uid: string, kind: "customer" | "agent", appNo: string, email: string, firstName: string, ip: string | undefined) {
  await supabase.from("registration_status_history").insert({
    application_no: appNo, from_status: null, to_status: "CLERK_VERIFICATION_PENDING", actor_id: uid, note: "Submitted",
  });
  await supabase.from("consent_records").insert({ user_id: uid, purpose: `${kind}_registration`, version: CONSENT_VERSION, ip: ip ?? null });
  await sendVerification(uid, email, firstName);
  await enqueue(email, "Registration received", [
    `Hello ${firstName},`,
    `Your application number is ${appNo}. Please verify your email using the separate message we sent, then sign in to track your application.`,
  ]);
}

register.post("/customer", submitLimiter, asyncH(async (req, res) => {
  const p = customerSchema.safeParse(req.body);
  if (!p.success) throw new ApiError(400, "ERR_VALID_004", p.error.issues[0].message);
  const v = p.data;

  const uid = await createAccount(v.email, v.password, "customer", `${v.firstName} ${v.lastName}`);
  const { data, error } = await supabase.from("customer_registrations").insert({
    user_id: uid, status: "CLERK_VERIFICATION_PENDING", title: v.title, first_name: v.firstName, last_name: v.lastName,
    dob: v.dob, mobile: v.mobile, email: v.email, address: v.address, pincode: v.pincode, state: v.state,
    district: v.district, city: v.city, place: v.place, available_for_call: v.availableForCall === "YES",
    call_preference: v.callPreference ?? null, call_date: v.callDate ?? null, call_time: v.callTime ?? null,
    consent_at: new Date().toISOString(),
  }).select("application_no").single();
  if (error || !data) {
    await rollback(uid);
    throw new ApiError(500, "ERR_DB_002", "Could not save your registration. Please try again.");
  }
  await finish(uid, "customer", data.application_no, v.email, v.firstName, req.ip);
  res.status(201).json({ applicationNo: data.application_no });
}));

const REQUIRED_DOCS = ["education", "profile_pic", "signature"]; // PAN, Aadhaar and bank proof are optional

register.post("/agent", submitLimiter, asyncH(async (req, res) => {
  const p = agentSchema.safeParse(req.body);
  if (!p.success) throw new ApiError(400, "ERR_VALID_005", p.error.issues[0].message);
  const v = p.data;

  // Cross-field rules, checked BEFORE any account is created so a bad form never leaves debris.
  if (v.companies.some((c) => !companiesFor(v.associations).includes(c))) throw new ApiError(400, "ERR_VALID_013", "Choose companies that match your associations");
  if (v.achievements.some((a) => !ACHIEVEMENTS.includes(a))) throw new ApiError(400, "ERR_VALID_014", "Invalid achievement");

  const { data: docs } = await supabase.from("registration_documents").select("id,doc_type").eq("draft_id", v.draftId);
  const have = new Set((docs ?? []).map((d) => d.doc_type as string));
  const missing = REQUIRED_DOCS.filter((d) => !have.has(d));
  if (missing.length) throw new ApiError(400, "ERR_VALID_015", `Please upload: ${missing.join(", ").replace(/_/g, " ")}`);
  if (v.accountNumber && !have.has("bank_proof")) throw new ApiError(400, "ERR_VALID_016", "Please upload your bank proof document");
  if (!v.bio && !have.has("bio_file")) throw new ApiError(400, "ERR_VALID_018", "Write your bio (at least 100 characters) or upload it");
  if (!v.experience && !have.has("experience_file")) throw new ApiError(400, "ERR_VALID_019", "Describe your experience (at least 100 characters) or upload it");

  const uid = await createAccount(v.email, v.password, "agent", `${v.firstName} ${v.lastName}`);
  const { data, error } = await supabase.from("agent_registrations").insert({
    user_id: uid, status: "CLERK_VERIFICATION_PENDING", title: v.title, first_name: v.firstName, last_name: v.lastName,
    dob: v.dob, mobile: v.mobile, email: v.email, address: v.address, pincode: v.pincode, state: v.state,
    district: v.district, city: v.city, place: v.place,
    // PAN, Aadhaar and the account number are stored encrypted (AES-256-GCM); only the last 4 are kept readable.
    pan_enc: v.panNumber ? encryptData(v.panNumber) : null, pan_last4: v.panNumber ? v.panNumber.slice(-4) : null,
    aadhaar_enc: v.aadhaarNumber ? encryptData(v.aadhaarNumber) : null, aadhaar_last4: v.aadhaarNumber ? v.aadhaarNumber.slice(-4) : null,
    account_enc: v.accountNumber ? encryptData(v.accountNumber) : null, account_last4: v.accountNumber ? v.accountNumber.slice(-4) : null,
    associations: v.associations, companies: v.companies, achievements: v.achievements,
    bio: v.bio ?? null, experience: v.experience ?? null,
    available_for_work: v.availableForWork === "YES", work_mode: v.workMode ?? null,
    education_qualification: v.educationQualification, education_roll_no: v.educationRollNo,
    bank_proof_type: v.bankProofType ?? null, account_type: v.accountType ?? null, ifsc: v.ifsc ?? null, bank_name: v.bankName ?? null, branch_name: v.branchName ?? null,
    consent_at: new Date().toISOString(),
  }).select("id,application_no").single();
  if (error || !data) {
    await rollback(uid);
    throw new ApiError(500, "ERR_DB_003", "Could not save your registration. Please try again.");
  }

  const { error: dErr } = await supabase.from("registration_documents")
    .update({ kind: "agent", registration_id: data.id, owner_id: uid, draft_id: null }).eq("draft_id", v.draftId);
  if (dErr) {
    await rollback(uid);
    throw new ApiError(500, "ERR_DB_003", "Could not save your documents. Please try again.");
  }
  await finish(uid, "agent", data.application_no, v.email, v.firstName, req.ip);
  res.status(201).json({ applicationNo: data.application_no });
}));
