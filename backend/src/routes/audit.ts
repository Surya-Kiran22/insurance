import { Router } from "express";
import { z } from "zod";
import { supabase } from "../supabase.js";
import { ApiError, asyncH } from "../http.js";
import { authenticate, requireActive, requirePerm, requireStaff } from "../auth.js";
import { audit } from "../audit.js";
import { istStamp, sendExport } from "../exporter.js";
import type { Col, Format } from "../exporter.js";

export const auditRoutes = Router();
auditRoutes.use(authenticate, requireStaff, requireActive);

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const filters = z.object({
  from: day.optional(),                       // inclusive, IST calendar day
  to: day.optional(),                         // inclusive, IST calendar day
  action: z.string().regex(/^[a-z0-9._]{0,60}$/).optional(),
  actor: z.string().uuid().optional(),
  target: z.string().regex(/^[A-Za-z0-9@._-]{0,60}$/).optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
});
const EXPORT_CAP = 10_000;

// Day / month / year / range are all just a From-To pair; the page turns "May 2026" into 2026-05-01..2026-05-31.
const startOf = (d: string) => new Date(`${d}T00:00:00+05:30`).toISOString();
const endExclusive = (d: string) => new Date(new Date(`${d}T00:00:00+05:30`).getTime() + 86_400_000).toISOString();

async function fetchRows(f: z.infer<typeof filters>, from: number, to: number) {
  let q = supabase.from("audit_log").select("id,at,actor_id,actor_role,action,target,old_value,new_value,ip", { count: "exact" })
    .order("id", { ascending: false }).range(from, to);
  if (f.from) q = q.gte("at", startOf(f.from));
  if (f.to) q = q.lt("at", endExclusive(f.to));
  if (f.action) q = q.ilike("action", `${f.action}%`);
  if (f.actor) q = q.eq("actor_id", f.actor);
  if (f.target) q = q.ilike("target", `%${f.target}%`);
  const { data, count, error } = await q;
  if (error) throw new ApiError(503, "ERR_DB_004", "Please try again shortly");
  const ids = [...new Set((data ?? []).map((r) => r.actor_id).filter(Boolean) as string[])];
  const { data: people } = ids.length ? await supabase.from("profiles").select("id,email,full_name").in("id", ids) : { data: [] as any[] };
  const by = new Map<string, any>((people ?? []).map((p: any) => [p.id, p] as [string, any]));
  const rows = (data ?? []).map((r) => {
    const p = r.actor_id ? by.get(r.actor_id) : null;
    return {
      id: r.id, at: r.at, when: istStamp(r.at), actor: p ? `${p.full_name ?? ""} <${p.email}>`.trim() : r.actor_id ? r.actor_id : "system / public",
      role: r.actor_role ?? "", action: r.action, target: r.target ?? "",
      old_value: r.old_value ? JSON.stringify(r.old_value) : "", new_value: r.new_value ? JSON.stringify(r.new_value) : "", ip: r.ip ?? "",
    };
  });
  return { rows, total: count ?? 0 };
}

const COLS: Col[] = [
  { header: "Date and time (IST)", key: "when", width: 22 }, { header: "Done by", key: "actor", width: 28 }, { header: "Role", key: "role", width: 12 },
  { header: "Action", key: "action", width: 20 }, { header: "Target", key: "target", width: 20 },
  { header: "Old value", key: "old_value", width: 30 }, { header: "New / approved value", key: "new_value", width: 30 }, { header: "IP", key: "ip", width: 14 },
];

auditRoutes.get("/", requirePerm("audit", "view"), asyncH(async (req, res) => {
  const f = filters.safeParse(req.query);
  if (!f.success) throw new ApiError(400, "ERR_VALID_060", "Check the filters");
  const size = 50;
  const { rows, total } = await fetchRows(f.data, (f.data.page - 1) * size, f.data.page * size - 1);
  res.json({ rows, total, page: f.data.page, pageSize: size });
}));

auditRoutes.get("/export", requirePerm("audit", "export"), asyncH(async (req, res) => {
  const f = filters.safeParse(req.query);
  const format = z.enum(["xlsx", "docx", "pdf"]).safeParse(req.query.format);
  if (!f.success || !format.success) throw new ApiError(400, "ERR_VALID_060", "Check the filters and format");
  const { rows, total } = await fetchRows(f.data, 0, EXPORT_CAP - 1);
  await audit({ actorId: req.user!.id, actorRole: req.user!.role, action: "export.audit", newValue: { format: format.data, rows: rows.length, total, filters: { ...f.data, page: undefined } }, ip: req.ip });
  await sendExport(res, format.data as Format, `Audit log${total > EXPORT_CAP ? ` (first ${EXPORT_CAP} of ${total})` : ""}`, COLS, rows, "audit-log");
}));

// Summary report of applications (no personal documents or numbers).
auditRoutes.get("/report/registrations", requirePerm("exports", "export"), asyncH(async (req, res) => {
  const f = filters.pick({ from: true, to: true }).safeParse(req.query);
  const format = z.enum(["xlsx", "docx", "pdf"]).safeParse(req.query.format);
  if (!f.success || !format.success) throw new ApiError(400, "ERR_VALID_060", "Check the filters and format");

  const out: Array<Record<string, unknown>> = [];
  for (const [kind, table] of [["Agent", "agent_registrations"], ["Customer", "customer_registrations"]] as const) {
    let q = supabase.from(table).select("application_no,first_name,last_name,status,created_at,l1_by,l1_at,l2_by,l2_at").order("created_at", { ascending: false }).limit(EXPORT_CAP);
    if (f.data.from) q = q.gte("created_at", startOf(f.data.from));
    if (f.data.to) q = q.lt("created_at", endExclusive(f.data.to));
    const { data } = await q;
    for (const r of data ?? []) out.push({ ...r, kind });
  }
  const ids = [...new Set(out.flatMap((r) => [r.l1_by, r.l2_by]).filter(Boolean) as string[])];
  const { data: people } = ids.length ? await supabase.from("profiles").select("id,email").in("id", ids) : { data: [] as any[] };
  const by = new Map((people ?? []).map((p) => [p.id, p.email]));
  const rows = out.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, EXPORT_CAP).map((r) => ({
    application_no: r.application_no, kind: r.kind, name: `${r.first_name} ${r.last_name}`, status: r.status, submitted: istStamp(r.created_at as string),
    l1: r.l1_by ? `${by.get(r.l1_by as string) ?? ""} ${istStamp(r.l1_at as string)}` : "", l2: r.l2_by ? `${by.get(r.l2_by as string) ?? ""} ${istStamp(r.l2_at as string)}` : "",
  }));
  await audit({ actorId: req.user!.id, actorRole: req.user!.role, action: "export.registrations", newValue: { format: format.data, rows: rows.length }, ip: req.ip });
  await sendExport(res, format.data as Format, "Applications report", [
    { header: "Application", key: "application_no", width: 16 }, { header: "Type", key: "kind", width: 10 }, { header: "Name", key: "name", width: 22 },
    { header: "Status", key: "status", width: 18 }, { header: "Submitted (IST)", key: "submitted", width: 22 },
    { header: "First-level approval", key: "l1", width: 32 }, { header: "Second-level approval", key: "l2", width: 32 },
  ], rows, "applications-report");
}));
