import { Router } from "express";
import { z } from "zod";
import rateLimit from "express-rate-limit";
import { supabase } from "../supabase.js";
import { ApiError, asyncH } from "../http.js";
import { anonClient, authenticate, invalidateUser, requireStaff } from "../auth.js";
import type { StaffRole } from "../auth.js";
import { decrypt, encrypt, signTicket, verifyTicket } from "../crypto.js";
import { checkCode, newSecret, otpUri } from "../totp.js";
import { audit } from "../audit.js";
import { password as passwordRule } from "../validators.js";
import { sendVerification } from "../email.js";

export const authRoutes = Router();

const MFA_ROLES: StaffRole[] = ["super_admin", "manager"];
const MAX_FAILS = 5;
const WINDOW_MIN = 15;

const loginLimiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false });
const resendLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 5, standardHeaders: true, legacyHeaders: false });
const generic = () => new ApiError(401, "ERR_AUTH_001", "Invalid email or password");

async function assertNotLocked(email: string) {
  const since = new Date(Date.now() - WINDOW_MIN * 60_000).toISOString();
  const { count } = await supabase
    .from("login_attempts").select("id", { count: "exact", head: true })
    .eq("email", email).eq("success", false).gte("at", since);
  if ((count ?? 0) >= MAX_FAILS) {
    throw new ApiError(429, "ERR_AUTH_004", `Too many failed attempts. Try again in ${WINDOW_MIN} minutes.`);
  }
}

const record = (email: string, ip: string | undefined, success: boolean) =>
  supabase.from("login_attempts").insert({ email, ip: ip ?? null, success });

async function profileOf(uid: string) {
  const { data } = await supabase
    .from("profiles")
    .select("id,email,kind,staff_role,status,mfa_enabled,mfa_secret_enc,mfa_pending_enc,must_change_password")
    .eq("id", uid).maybeSingle();
  return data;
}
type Prof = NonNullable<Awaited<ReturnType<typeof profileOf>>>;
const alive = (p: Prof | null): p is Prof => !!p && p.status !== "blocked" && p.status !== "rejected";
const staffAllowed = (p: Prof | null): p is Prof => alive(p) && p.kind === "staff";

type SessionOut = { access_token: string; refresh_token: string; expires_at?: number };
const slim = (s: SessionOut): SessionOut => ({ access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at });

// Staff only: after password + MFA succeeded, mint a session without asking for the password again.
async function issueStaffSession(p: Prof, ip: string | undefined) {
  const { data: link, error } = await supabase.auth.admin.generateLink({ type: "magiclink", email: p.email! });
  if (error || !link.properties?.hashed_token) throw new ApiError(500, "ERR_AUTH_005", "Could not start session");
  const { data, error: vErr } = await anonClient().auth.verifyOtp({ token_hash: link.properties.hashed_token, type: "magiclink" });
  if (vErr || !data.session) throw new ApiError(500, "ERR_AUTH_005", "Could not start session");
  await supabase.from("login_attempts").delete().eq("email", p.email!.toLowerCase()).eq("success", false);
  await record(p.email!.toLowerCase(), ip, true);
  await audit({ actorId: p.id, actorRole: p.staff_role, action: "staff.login", target: p.email, ip });
  return { step: "session" as const, session: slim(data.session) };
}

// ---------------- staff login ----------------
authRoutes.post("/staff-login", loginLimiter, asyncH(async (req, res) => {
  const body = z.object({ email: z.string().email().max(120), password: z.string().min(1).max(200) }).safeParse(req.body);
  if (!body.success) throw generic();
  const email = body.data.email.toLowerCase();
  const ip = req.ip;

  await assertNotLocked(email);
  const { data, error } = await anonClient().auth.signInWithPassword({ email, password: body.data.password });
  const prof = data?.user ? await profileOf(data.user.id) : null;
  if (error || !data.user || !staffAllowed(prof)) {
    await record(email, ip, false);
    await audit({ action: "staff.login.failed", target: email, ip });
    throw generic();
  }
  void supabase.auth.admin.signOut(data.session.access_token).catch(() => undefined); // revoke the throwaway session

  const ticket = signTicket({ uid: prof.id, email });
  if (prof.mfa_enabled) return res.json({ step: "mfa_required", ticket });
  if (prof.staff_role && MFA_ROLES.includes(prof.staff_role)) return res.json({ step: "mfa_setup", ticket });
  res.json(await issueStaffSession(prof, ip));
}));

async function ticketProfile(raw: unknown) {
  const t = typeof raw === "string" ? verifyTicket(raw) : null;
  if (!t) throw new ApiError(401, "ERR_AUTH_006", "Login step expired. Please sign in again.");
  const p = await profileOf(t.uid);
  if (!staffAllowed(p)) throw generic();
  return p;
}

authRoutes.post("/mfa/setup", loginLimiter, asyncH(async (req, res) => {
  const p = await ticketProfile(req.body?.ticket);
  if (p.mfa_enabled) throw new ApiError(409, "ERR_AUTH_007", "Two-step verification is already set up");
  const secret = newSecret();
  await supabase.from("profiles").update({ mfa_pending_enc: encrypt(secret) }).eq("id", p.id);
  res.json({ secret, uri: otpUri(p.email!, secret) });
}));

authRoutes.post("/mfa/enable", loginLimiter, asyncH(async (req, res) => {
  const p = await ticketProfile(req.body?.ticket);
  const email = p.email!.toLowerCase();
  await assertNotLocked(email);
  if (!p.mfa_pending_enc) throw new ApiError(400, "ERR_AUTH_008", "Start setup first");
  if (!checkCode(String(req.body?.code ?? ""), decrypt(p.mfa_pending_enc))) {
    await record(email, req.ip, false);
    throw new ApiError(401, "ERR_AUTH_009", "That code is not correct");
  }
  await supabase.from("profiles").update({ mfa_enabled: true, mfa_secret_enc: p.mfa_pending_enc, mfa_pending_enc: null }).eq("id", p.id);
  await audit({ actorId: p.id, actorRole: p.staff_role, action: "staff.mfa.enabled", target: email, ip: req.ip });
  invalidateUser(p.id);
  res.json(await issueStaffSession({ ...p, mfa_enabled: true }, req.ip));
}));

authRoutes.post("/mfa/verify", loginLimiter, asyncH(async (req, res) => {
  const p = await ticketProfile(req.body?.ticket);
  const email = p.email!.toLowerCase();
  await assertNotLocked(email);
  if (!p.mfa_enabled || !p.mfa_secret_enc || !checkCode(String(req.body?.code ?? ""), decrypt(p.mfa_secret_enc))) {
    await record(email, req.ip, false);
    await audit({ actorId: p.id, action: "staff.mfa.failed", target: email, ip: req.ip });
    throw new ApiError(401, "ERR_AUTH_009", "That code is not correct");
  }
  res.json(await issueStaffSession(p, req.ip));
}));

// ---------------- customer / agent login ----------------
authRoutes.post("/user-login", loginLimiter, asyncH(async (req, res) => {
  const body = z.object({ email: z.string().email().max(120), password: z.string().min(1).max(200) }).safeParse(req.body);
  if (!body.success) throw generic();
  const email = body.data.email.toLowerCase();
  await assertNotLocked(email);

  const { data, error } = await anonClient().auth.signInWithPassword({ email, password: body.data.password });
  if (error || !data.user || !data.session) {
    // Only reveal "not verified" when the password was right (Supabase only says so in that case).
    if (/not confirmed/i.test(error?.message ?? "")) {
      throw new ApiError(403, "ERR_AUTH_020", "Please verify your email first. Check your inbox for our message.");
    }
    await record(email, req.ip, false);
    throw generic();
  }
  const prof = await profileOf(data.user.id);
  if (!alive(prof) || prof.kind === "staff") {
    await record(email, req.ip, false); // staff must use the staff login
    throw generic();
  }
  await supabase.from("login_attempts").delete().eq("email", email).eq("success", false);
  await record(email, req.ip, true);
  await audit({ actorId: prof.id, actorRole: prof.kind, action: "user.login", target: email, ip: req.ip });
  res.json({ session: slim(data.session) });
}));

authRoutes.post("/verify-email", loginLimiter, asyncH(async (req, res) => {
  const t = typeof req.body?.token === "string" ? verifyTicket(req.body.token, "verify") : null;
  if (!t) throw new ApiError(400, "ERR_AUTH_021", "This verification link is invalid or has expired. Request a new one from the sign-in page.");
  const { error } = await supabase.auth.admin.updateUserById(t.uid, { email_confirm: true });
  if (error) throw new ApiError(500, "ERR_AUTH_022", "Could not verify your email. Please try again.");
  await audit({ actorId: t.uid, action: "user.email.verified", target: t.email, ip: req.ip });
  res.json({ ok: true });
}));

// Always answers the same way, so it cannot be used to find out who is registered.
authRoutes.post("/resend-verification", resendLimiter, asyncH(async (req, res) => {
  const email = z.string().email().safeParse(String(req.body?.email ?? "").toLowerCase());
  if (email.success) {
    const { data: p } = await supabase.from("profiles").select("id,kind,full_name").eq("email", email.data).maybeSingle();
    if (p && p.kind !== "staff") {
      const { data: u } = await supabase.auth.admin.getUserById(p.id);
      if (u.user && !u.user.email_confirmed_at) await sendVerification(p.id, email.data, p.full_name ?? "there");
    }
  }
  res.json({ ok: true });
}));

// ---------------- shared ----------------
authRoutes.post("/refresh", loginLimiter, asyncH(async (req, res) => {
  const token = z.string().min(10).safeParse(req.body?.refresh_token);
  if (!token.success) throw new ApiError(401, "ERR_AUTH_010", "Session expired. Please sign in again.");
  const { data, error } = await anonClient().auth.refreshSession({ refresh_token: token.data });
  if (error || !data.session || !data.user) throw new ApiError(401, "ERR_AUTH_010", "Session expired. Please sign in again.");
  if (!alive(await profileOf(data.user.id))) throw new ApiError(401, "ERR_AUTH_010", "Session expired. Please sign in again.");
  res.json({ session: slim(data.session) });
}));

authRoutes.get("/me", authenticate, (req, res) => {
  const u = req.user!;
  res.json({
    id: u.id, email: u.email, fullName: u.fullName, kind: u.kind, role: u.role, status: u.status,
    mustChangePassword: u.mustChangePassword, perms: [...u.perms], ip: req.ip ?? "",
  });
});

authRoutes.post("/logout", authenticate, asyncH(async (req, res) => {
  const token = (req.headers.authorization ?? "").slice(7);
  await supabase.auth.admin.signOut(token).catch(() => undefined);
  await audit({ actorId: req.user!.id, actorRole: req.user!.role ?? req.user!.kind, action: "session.logout", ip: req.ip });
  res.json({ ok: true });
}));

authRoutes.post("/change-password", authenticate, requireStaff, asyncH(async (req, res) => {
  const pw = passwordRule.safeParse(req.body?.newPassword);
  if (!pw.success) throw new ApiError(400, "ERR_VALID_007", pw.error.issues[0].message);
  const u = req.user!;
  const { error } = await supabase.auth.admin.updateUserById(u.id, { password: pw.data });
  if (error) throw new ApiError(500, "ERR_AUTH_015", "Could not change password");
  await supabase.from("profiles").update({ must_change_password: false }).eq("id", u.id);
  invalidateUser(u.id);
  await audit({ actorId: u.id, actorRole: u.role, action: "staff.password.changed", ip: req.ip });
  res.json({ ok: true });
}));

