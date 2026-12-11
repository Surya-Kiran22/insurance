import { Router } from "express";
import { z } from "zod";
import { supabase } from "../supabase.js";
import { ApiError, asyncH } from "../http.js";
import { authenticate, requireActive, requireStaff } from "../auth.js";
import { audit } from "../audit.js";
import { config } from "../config.js";
import { isMaintenance, setMaintenance } from "../settings.js";

// Super Admin only: system health, maintenance switch, privacy requests, audit-chain check.
export const adminRoutes = Router();
adminRoutes.use(authenticate, requireStaff, requireActive, (req, _res, next) =>
  req.user?.role === "super_admin" ? next() : next(new ApiError(403, "ERR_AUTH_014", "Only a Super Admin can open this")));

const count = async (table: string, f: (q: any) => any) => {
  const { count: c } = await f(supabase.from(table).select("id", { count: "exact", head: true }));
  return c ?? 0;
};

adminRoutes.get("/health", asyncH(async (_req, res) => {
  const t0 = Date.now();
  const ping = await supabase.from("app_settings").select("key").limit(1);
  const dbMs = Date.now() - t0;
  const day = new Date(Date.now() - 86_400_000).toISOString();
  const [queued, failed, sending, sent24, pendingStaff, openRequests, failedLogins] = await Promise.all([
    count("email_queue", (q) => q.eq("status", "queued")),
    count("email_queue", (q) => q.eq("status", "failed")),
    count("email_queue", (q) => q.eq("status", "sending")),
    count("email_queue", (q) => q.eq("status", "sent").gte("sent_at", day)),
    count("profiles", (q) => q.eq("kind", "staff").eq("status", "pending")),
    count("data_requests", (q) => q.eq("status", "open")),
    count("login_attempts", (q) => q.eq("success", false).gte("at", day)),
  ]);
  res.json({
    db: { ok: !ping.error, ms: dbMs },
    email: { queued, sending, failed, sentLast24h: sent24, dailyLimit: config.EMAIL_DAILY_LIMIT },
    pendingStaffApprovals: pendingStaff, openPrivacyRequests: openRequests, failedLoginsLast24h: failedLogins,
    maintenance: await isMaintenance(),
    server: { uptimeSeconds: Math.round(process.uptime()), memoryMb: Math.round(process.memoryUsage().rss / 1048576), node: process.version },
  });
}));

adminRoutes.put("/maintenance", asyncH(async (req, res) => {
  const on = z.boolean().safeParse(req.body?.on);
  if (!on.success) throw new ApiError(400, "ERR_VALID_080", "Send on: true or false");
  await setMaintenance(on.data);
  await audit({ actorId: req.user!.id, actorRole: "super_admin", action: "admin.maintenance", newValue: { on: on.data }, ip: req.ip });
  res.json({ ok: true, maintenance: on.data });
}));

adminRoutes.get("/data-requests", asyncH(async (_req, res) => {
  const { data } = await supabase.from("data_requests").select("id,user_id,type,status,created_at,done_at").order("id", { ascending: false }).limit(100);
  const ids = [...new Set((data ?? []).map((r) => r.user_id))];
  const { data: people } = ids.length ? await supabase.from("profiles").select("id,email,full_name").in("id", ids) : { data: [] as any[] };
  const by = new Map<string, any>((people ?? []).map((p: any) => [p.id, p] as [string, any]));
  res.json({ requests: (data ?? []).map((r) => ({ ...r, user: by.get(r.user_id) ?? null })) });
}));

adminRoutes.post("/data-requests/:id/done", asyncH(async (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  await supabase.from("data_requests").update({ status: "done", done_at: new Date().toISOString() }).eq("id", id);
  await audit({ actorId: req.user!.id, actorRole: "super_admin", action: "privacy.request.done", target: String(id), ip: req.ip });
  res.json({ ok: true });
}));

// Re-computes the audit hash chain inside the database and reports any rows that no longer match.
adminRoutes.get("/audit-verify", asyncH(async (_req, res) => {
  const { data, error } = await supabase.rpc("verify_audit_chain", { p_limit: 5000 });
  if (error) throw new ApiError(503, "ERR_DB_004", "Could not run the check");
  res.json({ checked: 5000, tamperedRows: (data ?? []).map((r: { bad_id: number }) => r.bad_id) });
}));
