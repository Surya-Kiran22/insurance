// Usage (from backend/):
//   SEED_EMAIL=director@example.com SEED_PASSWORD='Str0ng#Pass' SEED_NAME='Director' npm run seed:admin
// Creates the first Super Admin. Run once, by the developer. MFA is set up at first login.
import { supabase } from "../src/supabase.js";

const email = process.env.SEED_EMAIL?.toLowerCase();
const password = process.env.SEED_PASSWORD;
const name = process.env.SEED_NAME ?? "Super Admin";

if (!email || !password) {
  console.error("Set SEED_EMAIL and SEED_PASSWORD");
  process.exit(1);
}

const { data, error } = await supabase.auth.admin.createUser({
  email, password, email_confirm: true, app_metadata: { kind: "staff", role: "super_admin" },
});
if (error || !data.user) {
  console.error("Could not create auth user:", error?.message);
  process.exit(1);
}

const { error: pErr } = await supabase.from("profiles").insert({
  id: data.user.id, kind: "staff", staff_role: "super_admin", status: "active",
  email, full_name: name, must_change_password: false, approved_at: new Date().toISOString(),
});
if (pErr) {
  await supabase.auth.admin.deleteUser(data.user.id);
  console.error("Could not create profile:", pErr.message);
  process.exit(1);
}
console.log("Super Admin created:", email);
