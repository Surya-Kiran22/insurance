// Usage (from backend/, with .env filled in and migrations 001-004 applied):
//   npm run seed:demo
// Creates DEMO data for testing only: one Super Admin, one verified customer (with a registration) and one verified agent
// (with a registration). Safe to run twice: existing accounts are skipped. Never run this against a live production database.
// All names, numbers and addresses below are made up.
import { supabase } from "../src/supabase.js";
import { encryptData } from "../src/crypto.js";

const ADMIN = { email: "admin.demo@example.com", password: "Admin@Demo2026!", name: "Demo Admin" };
const USER = { email: "customer.demo@example.com", password: "User@Demo2026!" };
const AGENT = { email: "agent.demo@example.com", password: "Agent@Demo2026!" };

async function makeAuth(email: string, password: string, appMeta: Record<string, unknown>): Promise<string | null> {
  const { data, error } = await supabase.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: appMeta });
  if (error || !data.user) { console.log(`skip ${email}: ${error?.message ?? "unknown error"}`); return null; }
  return data.user.id;
}

const adminId = await makeAuth(ADMIN.email, ADMIN.password, { kind: "staff", role: "super_admin" });
if (adminId) {
  const { error } = await supabase.from("profiles").insert({
    id: adminId, kind: "staff", staff_role: "super_admin", status: "active", email: ADMIN.email, full_name: ADMIN.name,
    must_change_password: false, approved_at: new Date().toISOString(),
  });
  console.log(error ? `admin profile failed: ${error.message}` : `Super Admin created: ${ADMIN.email}`);
}

const common = {
  title: "Mr", dob: "1992-05-14", mobile: "9876543210", address: "12-3-45, Benz Circle Road", pincode: "520010",
  state: "Andhra Pradesh", district: "NTR", city: "Vijayawada", place: "Benz Circle", consent_at: new Date().toISOString(),
};

const custId = await makeAuth(USER.email, USER.password, { kind: "customer" });
if (custId) {
  await supabase.from("profiles").insert({ id: custId, kind: "customer", status: "active", email: USER.email, full_name: "Ravi Teja", must_change_password: false });
  const { error } = await supabase.from("customer_registrations").insert({
    ...common, user_id: custId, status: "CLERK_VERIFICATION_PENDING", first_name: "Ravi", last_name: "Teja", email: USER.email,
    available_for_call: true, call_preference: "day_time", call_date: "2027-01-15", call_time: "11:30",
  });
  console.log(error ? `customer registration failed: ${error.message}` : `Customer created: ${USER.email}`);
}

const agentId = await makeAuth(AGENT.email, AGENT.password, { kind: "agent" });
if (agentId) {
  await supabase.from("profiles").insert({ id: agentId, kind: "agent", status: "active", email: AGENT.email, full_name: "Sita Lakshmi", must_change_password: false });
  const { error } = await supabase.from("agent_registrations").insert({
    ...common, user_id: agentId, status: "CLERK_VERIFICATION_PENDING", title: "Ms", first_name: "Sita", last_name: "Lakshmi", email: AGENT.email,
    dob: "1990-08-21", mobile: "9123456780",
    pan_enc: encryptData("ABCDE1234F"), pan_last4: "234F",
    account_enc: encryptData("123456789012"), account_last4: "9012",
    associations: ["LI", "Health"], companies: [], achievements: [],
    bio: "Insurance advisor with eight years of experience helping families in Krishna district choose term, health and savings plans, handling claims paperwork and renewals, and teaching customers how policies actually work.",
    experience: "Worked as a field advisor for a life insurer for five years, then as an independent health insurance agent for three years. Handled more than four hundred policies, claim support and yearly renewal reviews.",
    available_for_work: true, work_mode: "full_time", education_qualification: "Graduate", education_roll_no: "DEMO-2012-0457",
    bank_proof_type: "cancelled_cheque", account_type: "SB", ifsc: "SBIN0000001", bank_name: "State Bank of India", branch_name: "Vijayawada Main",
  });
  console.log(error ? `agent registration failed: ${error.message}` : `Agent created: ${AGENT.email} (no documents uploaded)`);
}
console.log("Done. Sign in: admin at /staff-login (you will set up the authenticator app), customer and agent at /login.");
