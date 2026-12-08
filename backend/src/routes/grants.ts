import { Router } from "express";
import { z } from "zod";
import { supabase } from "../supabase.js";
import { ApiError, asyncH } from "../http.js";
import { authenticate, requireActive, requireStaff } from "../auth.js";
import { audit } from "../audit.js";
import { APP_NO_RE, grantExpiry } from "../rules.js";

// Super Admin only: time-boxed rights that let staff act on (or open) applications they normally cannot.
export const grantRoutes = Router();
grantRoutes.use(authenticate, requireStaff, requireActive, (req, _res, next) =>
  req.user?.role === "super_admin" ? next() : next(new ApiError(403, "ERR_AUTH_014", "Only a Super Admin can manage grants")));

grantRoutes.get("/", asyncH(async (_req, res) => {
  const { data } = await supabase.from("application_grants").select("*").gt("expires_at", new Date().toISOString()).order("id", { ascending: false }).limit(200);
  const ids = [...new Set((data ?? []).map((g) => g.user_id))];
  const { data: people } = ids.length ? await supabase.from("profiles").select("id,email,full_name,staff_role").in("id", ids) : { data: [] as any[] };
  const by = new Map<string, any>((people ?? []).map((p: any) => [p.id, p] as [string, any]));
  res.json({ grants: (data ?? []).map((g) => ({ ...g, user: by.get(g.user_id) ?? null })) });
}));

const body = z.object({
  userId: z.string().uuid(),
  purpose: z.enum(["view", "approve"]),
  scope: z.enum(["day", "month", "year", "application"]),
  applicationNo: z.string().regex(APP_NO_RE).optional(),
});

grantRoutes.post("/", asyncH(async (req, res) => {
  const b = body.safeParse(req.body);
  if (!b.success) throw new ApiError(400, "ERR_VALID_050", "Check the grant details");
  const g = b.data;
  // Viewing approved data is strictly one application at a time. Approval rights can cover a day/month/year.
  if (g.purpose === "view" && !g.applicationNo) throw new ApiError(400, "ERR_VALID_051", "Viewing needs one application number");
  if (g.purpose === "approve" && g.scope === "application" && !g.applicationNo) throw new ApiError(400, "ERR_VALID_052", "Enter the application number");
  const { data: target } = await supabase.from("profiles").select("id,staff_role,status,email").eq("id", g.userId).eq("kind", "staff").maybeSingle();
  if (!target || target.status !== "active" || !["clerk", "supervisor", "manager"].includes(target.staff_role ?? "")) {
    throw new ApiError(400, "ERR_VALID_053", "Choose an active clerk, supervisor or manager");
  }
  const appNo = g.purpose === "view" || g.scope === "application" ? g.applicationNo ?? null : null;
  const { data, error } = await supabase.from("application_grants").insert({
    user_id: g.userId, purpose: g.purpose, scope: g.scope, application_no: appNo,
    expires_at: grantExpiry(g.scope).toISOString(), granted_by: req.user!.id,
  }).select("id,expires_at").single();
  if (error || !data) throw new ApiError(503, "ERR_DB_004", "Please try again shortly");
  await audit({ actorId: req.user!.id, actorRole: "super_admin", action: "grant.create", target: target.email, newValue: { ...g, expires_at: data.expires_at }, ip: req.ip });
  res.status(201).json({ id: data.id, expires_at: data.expires_at });
}));

grantRoutes.delete("/:id", asyncH(async (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  await supabase.from("application_grants").delete().eq("id", id);
  await audit({ actorId: req.user!.id, actorRole: "super_admin", action: "grant.revoke", target: String(id), ip: req.ip });
  res.json({ ok: true });
}));
