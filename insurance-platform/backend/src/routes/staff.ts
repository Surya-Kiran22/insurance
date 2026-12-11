import { Router } from "express";
import { z } from "zod";
import { supabase } from "../supabase.js";
import { ApiError, asyncH } from "../http.js";
import {
  ACTIONS, MODULES, ROLE_DEFAULTS, authenticate, hasPerm, invalidateUser, requireActive, requirePerm, requireStaff,
} from "../auth.js";
import type { AuthUser, StaffRole } from "../auth.js";
import { audit } from "../audit.js";
import { appUrl, enqueue } from "../email.js";
import { password as passwordRule } from "../validators.js";

export const staffRoutes = Router();
staffRoutes.use(authenticate, requireStaff, requireActive);

const uuid = z.string().uuid();

type Target = {
  id: string; staff_role: StaffRole; status: string;
  reporting_manager_id: string | null; supervisor_id: string | null;
};

// What may `actor` do to `t`? One function, used by every route and by the list view.
function rights(actor: AuthUser, t: Target) {
  const none = { view: false, approve: false, block: false, permissions: false };
  if (actor.id === t.id) return none;
  if (actor.role === "super_admin") {
    return { view: true, approve: t.status === "pending", block: true, permissions: true };
  }
  if (actor.role === "manager" && t.reporting_manager_id === actor.id) {
    return {
      view: true,
      approve: t.status === "pending" && t.staff_role === "clerk", // reporting manager approves clerks
      block: true,
      permissions: t.staff_role === "supervisor" || t.staff_role === "clerk",
    };
  }
  if (actor.role === "supervisor" && t.supervisor_id === actor.id && t.staff_role === "clerk") {
    return { view: true, approve: false, block: true, permissions: true };
  }
  return none;
}

const COLS = "id,email,full_name,staff_role,status,reporting_manager_id,supervisor_id,created_at,approved_at,mfa_enabled";

async function getTarget(id: string): Promise<Target> {
  if (!uuid.safeParse(id).success) throw new ApiError(400, "ERR_VALID_008", "Invalid id");
  const { data } = await supabase
    .from("profiles")
    .select("id,staff_role,status,reporting_manager_id,supervisor_id")
    .eq("id", id)
    .eq("kind", "staff")
    .maybeSingle();
  if (!data) throw new ApiError(404, "ERR_NOTFOUND_002", "Staff member not found");
  return data as Target;
}

function scoped(actor: AuthUser, id: string, t: Target, key: "view" | "approve" | "block" | "permissions") {
  void id;
  // Same message for "missing" and "not yours" so ids cannot be probed.
  if (!rights(actor, t)[key]) throw new ApiError(403, "ERR_AUTH_016", "You cannot perform this action on this user");
}

// ---------- list (scoped to the actor's own tree) ----------
staffRoutes.get("/", requirePerm("staff", "view"), asyncH(async (req, res) => {
  const u = req.user!;
  let q = supabase.from("profiles").select(COLS).eq("kind", "staff").order("created_at", { ascending: false }).limit(200);
  if (u.role === "manager") q = q.eq("reporting_manager_id", u.id);
  else if (u.role === "supervisor") q = q.eq("supervisor_id", u.id);
  else if (u.role === "clerk") throw new ApiError(403, "ERR_AUTH_014", "You do not have permission for this action");
  const { data, error } = await q;
  if (error) throw new ApiError(503, "ERR_DB_004", "Please try again shortly");

  res.json({
    staff: (data ?? []).map((r: any) => ({
      ...r,
      can: rights(u, { id: r.id, staff_role: r.staff_role, status: r.status, reporting_manager_id: r.reporting_manager_id, supervisor_id: r.supervisor_id }),
    })),
  });
}));

// ---------- create ----------
const createSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(120),
  fullName: z.string().trim().min(2).max(80),
  password: passwordRule, // temporary password; user must change it at first login
});

staffRoutes.post("/", requirePerm("staff", "create"), asyncH(async (req, res) => {
  const actor = req.user!;
  const body = createSchema.safeParse(req.body);
  if (!body.success) throw new ApiError(400, "ERR_VALID_009", body.error.issues[0].message);

  // Who creates whom: Super Admin -> Manager -> Supervisor -> Clerk.
  const roleToCreate: StaffRole | null =
    actor.role === "super_admin" ? "manager" : actor.role === "manager" ? "supervisor" : actor.role === "supervisor" ? "clerk" : null;
  if (!roleToCreate) throw new ApiError(403, "ERR_AUTH_014", "You cannot create users");

  const { data: created, error } = await supabase.auth.admin.createUser({
    email: body.data.email, password: body.data.password, email_confirm: true,
    app_metadata: { kind: "staff", role: roleToCreate },
  });
  if (error || !created.user) {
    if (error?.message?.toLowerCase().includes("already")) throw new ApiError(409, "ERR_AUTH_002", "This email is already registered");
    throw new ApiError(500, "ERR_AUTH_003", "Could not create user");
  }

  const autoApproved = roleToCreate === "manager"; // created by a Super Admin, the top of the tree
  const row = {
    id: created.user.id, kind: "staff", staff_role: roleToCreate, email: body.data.email, full_name: body.data.fullName,
    status: autoApproved ? "active" : "pending",
    reporting_manager_id: roleToCreate === "supervisor" ? actor.id : roleToCreate === "clerk" ? actor.reportingManagerId : null,
    supervisor_id: roleToCreate === "clerk" ? actor.id : null,
    created_by: actor.id,
    approved_by: autoApproved ? actor.id : null,
    approved_at: autoApproved ? new Date().toISOString() : null,
    must_change_password: true,
  };
  const { error: pErr } = await supabase.from("profiles").insert(row);
  if (pErr) {
    await supabase.auth.admin.deleteUser(created.user.id);
    throw new ApiError(500, "ERR_DB_005", "Could not create user");
  }

  const defaults = ROLE_DEFAULTS[roleToCreate as Exclude<StaffRole, "super_admin">].map(([module, action]) => ({
    user_id: created.user!.id, module, action, granted_by: actor.id,
  }));
  await supabase.from("user_permissions").insert(defaults);
  if (!autoApproved) {
    await supabase.from("staff_approvals").insert({
      staff_id: created.user.id, level: roleToCreate === "supervisor" ? "super_admin" : "reporting_manager",
    });
  }
  await enqueue(body.data.email, "Your staff account was created", [
    `Hello ${body.data.fullName},`,
    `${actor.fullName ?? "A colleague"} created a ${roleToCreate} account for you. Ask them for your temporary password, then sign in with the link below. You will be asked to choose your own password.`,
  ], { link: { label: "Staff login", url: `${appUrl()}/staff-login` } });
  await audit({
    actorId: actor.id, actorRole: actor.role, action: "staff.create", target: body.data.email,
    newValue: { role: roleToCreate, status: row.status }, ip: req.ip,
  });
  res.status(201).json({ id: created.user.id, role: roleToCreate, status: row.status });
}));

// ---------- approve / reject ----------
async function decide(req: any, res: any, decision: "approved" | "rejected") {
  const actor: AuthUser = req.user;
  if (!hasPerm(actor, "staff", "approve")) throw new ApiError(403, "ERR_AUTH_014", "You do not have permission for this action");
  const t = await getTarget(req.params.id);
  scoped(actor, req.params.id, t, "approve");
  const note = z.string().trim().max(300).optional().parse(req.body?.note);
  if (decision === "rejected" && !note) throw new ApiError(400, "ERR_VALID_010", "A reason is required");

  // Concurrency guard: only flips if still pending.
  const { data, error } = await supabase
    .from("profiles")
    .update({
      status: decision === "approved" ? "active" : "rejected",
      approved_by: decision === "approved" ? actor.id : null,
      approved_at: decision === "approved" ? new Date().toISOString() : null,
    })
    .eq("id", t.id)
    .eq("status", "pending")
    .select("id");
  if (error) throw new ApiError(503, "ERR_DB_004", "Please try again shortly");
  if (!data?.length) throw new ApiError(409, "ERR_STATE_001", "This request was already handled");

  await supabase.from("staff_approvals")
    .update({ decision, decided_by: actor.id, decided_at: new Date().toISOString(), note: note ?? null })
    .eq("staff_id", t.id).eq("decision", "pending");
  invalidateUser(t.id);
  const { data: who } = await supabase.from("profiles").select("email,full_name").eq("id", t.id).maybeSingle();
  if (who?.email) {
    await enqueue(who.email, decision === "approved" ? "Your staff account is approved" : "Your staff account was not approved",
      [`Hello ${who.full_name ?? ""},`, decision === "approved" ? "Your account is now active. You can sign in." : `Your account was not approved. Reason: ${note}`],
      decision === "approved" ? { link: { label: "Staff login", url: `${appUrl()}/staff-login` } } : {});
  }
  await audit({ actorId: actor.id, actorRole: actor.role, action: `staff.${decision}`, target: t.id, oldValue: { status: "pending" }, newValue: { status: decision, note }, ip: req.ip });
  res.json({ ok: true });
}
staffRoutes.post("/:id/approve", asyncH((req, res) => decide(req, res, "approved")));
staffRoutes.post("/:id/reject", asyncH((req, res) => decide(req, res, "rejected")));

// ---------- block / unblock ----------
async function setBlocked(req: any, res: any, block: boolean) {
  const actor: AuthUser = req.user;
  if (!hasPerm(actor, "staff", "edit")) throw new ApiError(403, "ERR_AUTH_014", "You do not have permission for this action");
  const t = await getTarget(req.params.id);
  scoped(actor, req.params.id, t, "block");
  if (block && t.status === "blocked") throw new ApiError(409, "ERR_STATE_001", "Already blocked");
  if (!block && t.status !== "blocked") throw new ApiError(409, "ERR_STATE_001", "User is not blocked");
  const next = block ? "blocked" : "active";
  const { error } = await supabase.from("profiles").update({ status: next }).eq("id", t.id);
  if (error) throw new ApiError(503, "ERR_DB_004", "Please try again shortly");
  // Existing sessions stop working immediately: authenticate() rejects blocked users.
  invalidateUser(t.id);
  await audit({ actorId: actor.id, actorRole: actor.role, action: block ? "staff.block" : "staff.unblock", target: t.id, oldValue: { status: t.status }, newValue: { status: next }, ip: req.ip });
  res.json({ ok: true });
}
staffRoutes.post("/:id/block", asyncH((req, res) => setBlocked(req, res, true)));
staffRoutes.post("/:id/unblock", asyncH((req, res) => setBlocked(req, res, false)));

// ---------- permissions ----------
staffRoutes.get("/:id/permissions", requirePerm("staff", "edit"), asyncH(async (req, res) => {
  const t = await getTarget(String(req.params.id));
  scoped(req.user!, t.id, t, "permissions");
  const { data } = await supabase.from("user_permissions").select("module,action,expires_at").eq("user_id", t.id);
  res.json({ permissions: data ?? [] });
}));

const permSchema = z.object({
  permissions: z.array(z.object({
    module: z.enum(MODULES),
    action: z.enum(ACTIONS),
    expiresAt: z.string().datetime().nullable().optional(),
  })).max(MODULES.length * ACTIONS.length),
});

staffRoutes.put("/:id/permissions", requirePerm("staff", "edit"), asyncH(async (req, res) => {
  const actor = req.user!;
  const t = await getTarget(String(req.params.id));
  scoped(actor, t.id, t, "permissions");
  const body = permSchema.safeParse(req.body);
  if (!body.success) throw new ApiError(400, "ERR_VALID_011", "Invalid permissions");

  for (const p of body.data.permissions) {
    // Nobody can hand out rights they do not hold themselves.
    if (!hasPerm(actor, p.module, p.action)) throw new ApiError(403, "ERR_AUTH_017", `You cannot grant ${p.module}:${p.action}`);
    // Time-boxed rights are a Super Admin power.
    if (p.expiresAt && actor.role !== "super_admin") throw new ApiError(403, "ERR_AUTH_018", "Only a Super Admin can set an expiry");
    if (p.expiresAt && new Date(p.expiresAt).getTime() <= Date.now()) throw new ApiError(400, "ERR_VALID_012", "Expiry must be in the future");
  }

  const { data: before } = await supabase.from("user_permissions").select("module,action,expires_at").eq("user_id", t.id);
  await supabase.from("user_permissions").delete().eq("user_id", t.id);
  if (body.data.permissions.length) {
    const { error } = await supabase.from("user_permissions").insert(
      body.data.permissions.map((p) => ({
        user_id: t.id, module: p.module, action: p.action, granted_by: actor.id, expires_at: p.expiresAt ?? null,
      })),
    );
    if (error) throw new ApiError(503, "ERR_DB_004", "Please try again shortly");
  }
  invalidateUser(t.id);
  await audit({ actorId: actor.id, actorRole: actor.role, action: "staff.permissions.update", target: t.id, oldValue: before, newValue: body.data.permissions, ip: req.ip });
  res.json({ ok: true });
}));
