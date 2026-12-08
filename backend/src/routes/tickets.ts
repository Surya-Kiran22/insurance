import { Router } from "express";
import { z } from "zod";
import { supabase } from "../supabase.js";
import { ApiError, asyncH } from "../http.js";
import { authenticate, requireActive, requirePerm, requireStaff } from "../auth.js";
import { audit } from "../audit.js";
import { notifyUser } from "../email.js";
import { fullName, loadApp, setStatus } from "../core.js";
import { AGENT_FIELDS, CUSTOMER_FIELDS, fromColumn, validateField } from "../rules.js";

export const ticketRoutes = Router();
ticketRoutes.use(authenticate, requireStaff, requireActive);

const idOf = (v: unknown) => z.coerce.number().int().positive().parse(v);

// Supervisor + Manager + Super Admin see tickets; clerks do not.
ticketRoutes.get("/", requirePerm("registrations", "view"), asyncH(async (req, res) => {
  const u = req.user!;
  if (u.role === "clerk") throw new ApiError(403, "ERR_AUTH_014", "You do not have permission for this action");
  let q = supabase.from("edit_tickets").select("*").order("id", { ascending: false }).limit(100);
  if (u.role === "supervisor") q = q.eq("raised_by", u.id);
  const { data } = await q;
  const rows = data ?? [];
  // Names are allowed for staff by design; nothing else about the applicant is included here.
  const out: any[] = [];
  for (const t of rows) {
    const kind = t.application_no.startsWith("AGT-") ? "agent" : "customer";
    const { data: a } = await supabase.from(kind === "agent" ? "agent_registrations" : "customer_registrations")
      .select("first_name,last_name,status").eq("application_no", t.application_no).maybeSingle();
    out.push({ ...t, applicant: a ? fullName(a) : "-", application_status: a?.status ?? "-", kind });
  }
  res.json({ tickets: out });
}));

// The ticket's own supervisor may see the CURRENT values of only the fields the manager opened for editing.
ticketRoutes.get("/:id/fields", requirePerm("registrations", "edit"), asyncH(async (req, res) => {
  const u = req.user!;
  const { data: t } = await supabase.from("edit_tickets").select("*").eq("id", idOf(req.params.id)).maybeSingle();
  if (!t || t.raised_by !== u.id) throw new ApiError(404, "ERR_NOTFOUND_006", "Ticket not found");
  const { row } = await loadApp(t.application_no);
  const values: Record<string, string> = {};
  for (const f of t.editable_fields as string[]) values[f] = fromColumn(row[f]);
  res.json({ values });
}));

ticketRoutes.post("/", requirePerm("registrations", "edit"), asyncH(async (req, res) => {
  const u = req.user!;
  if (u.role !== "supervisor") throw new ApiError(403, "ERR_AUTH_014", "Only a supervisor raises edit tickets");
  const b = z.object({ applicationNo: z.string().max(20), reason: z.string().trim().min(10).max(300) }).safeParse(req.body);
  if (!b.success) throw new ApiError(400, "ERR_VALID_030", "Give the application number and a reason (10-300 characters)");
  const { row } = await loadApp(b.data.applicationNo);
  if (!["L2_PENDING", "APPROVED"].includes(row.status)) throw new ApiError(409, "ERR_STATE_002", "Tickets are only for applications that passed first-level approval");
  const { count } = await supabase.from("edit_tickets").select("id", { count: "exact", head: true }).eq("application_no", row.application_no).in("status", ["open", "approved", "edited"]);
  if ((count ?? 0) > 0) throw new ApiError(409, "ERR_STATE_007", "There is already an open ticket for this application");
  const { data, error } = await supabase.from("edit_tickets").insert({ application_no: row.application_no, raised_by: u.id, reason: b.data.reason }).select("id").single();
  if (error || !data) throw new ApiError(503, "ERR_DB_004", "Please try again shortly");
  await audit({ actorId: u.id, actorRole: u.role, action: "ticket.raise", target: row.application_no, newValue: { ticket: data.id, reason: b.data.reason }, ip: req.ip });
  res.status(201).json({ id: data.id });
}));

ticketRoutes.post("/:id/approve", requirePerm("registrations", "approve"), asyncH(async (req, res) => {
  const u = req.user!;
  if (u.role !== "manager" && u.role !== "super_admin") throw new ApiError(403, "ERR_AUTH_014", "Only a manager approves tickets");
  const id = idOf(req.params.id);
  const b = z.object({ fields: z.array(z.string().max(40)).min(1).max(20), note: z.string().trim().max(200).optional() }).safeParse(req.body);
  const { data: t } = await supabase.from("edit_tickets").select("*").eq("id", id).maybeSingle();
  if (!t) throw new ApiError(404, "ERR_NOTFOUND_006", "Ticket not found");
  if (t.status !== "open") throw new ApiError(409, "ERR_STATE_001", "This ticket was already handled");
  const { kind } = await loadApp(t.application_no);
  const allowed = (kind === "agent" ? AGENT_FIELDS : CUSTOMER_FIELDS) as readonly string[];
  if (!b.success || b.data.fields.some((f) => !allowed.includes(f))) throw new ApiError(400, "ERR_VALID_031", "Choose which fields the supervisor may edit");
  const { data: upd } = await supabase.from("edit_tickets")
    .update({ status: "approved", editable_fields: b.data.fields, approved_by: u.id, decided_at: new Date().toISOString(), manager_note: b.data.note ?? null })
    .eq("id", id).eq("status", "open").select("id");
  if (!upd?.length) throw new ApiError(409, "ERR_STATE_001", "This ticket was already handled");
  await audit({ actorId: u.id, actorRole: u.role, action: "ticket.approve", target: t.application_no, newValue: { ticket: id, fields: b.data.fields }, ip: req.ip });
  res.json({ ok: true });
}));

ticketRoutes.post("/:id/reject", requirePerm("registrations", "approve"), asyncH(async (req, res) => {
  const u = req.user!;
  if (u.role !== "manager" && u.role !== "super_admin") throw new ApiError(403, "ERR_AUTH_014", "Only a manager rejects tickets");
  const id = idOf(req.params.id);
  const note = z.string().trim().min(3).max(200).safeParse(req.body?.note);
  if (!note.success) throw new ApiError(400, "ERR_VALID_032", "Give a short reason");
  const { data: upd } = await supabase.from("edit_tickets")
    .update({ status: "rejected", approved_by: u.id, decided_at: new Date().toISOString(), manager_note: note.data })
    .eq("id", id).eq("status", "open").select("application_no");
  if (!upd?.length) throw new ApiError(409, "ERR_STATE_001", "This ticket was already handled");
  await audit({ actorId: u.id, actorRole: u.role, action: "ticket.reject", target: upd[0].application_no, newValue: { ticket: id, note: note.data }, ip: req.ip });
  res.json({ ok: true });
}));

// The supervisor edits ONLY the fields the manager listed. Nothing is applied yet: the applicant must accept first.
ticketRoutes.post("/:id/edit", requirePerm("registrations", "edit"), asyncH(async (req, res) => {
  const u = req.user!;
  const id = idOf(req.params.id);
  const { data: t } = await supabase.from("edit_tickets").select("*").eq("id", id).maybeSingle();
  if (!t || t.raised_by !== u.id) throw new ApiError(404, "ERR_NOTFOUND_006", "Ticket not found");
  if (t.status !== "approved") throw new ApiError(409, "ERR_STATE_008", "This ticket is not approved for editing");

  const b = z.object({ changes: z.record(z.string(), z.string()) }).safeParse(req.body);
  if (!b.success) throw new ApiError(400, "ERR_VALID_033", "Send the changes as field/value pairs");
  const { kind, row } = await loadApp(t.application_no);
  if (!["L2_PENDING", "APPROVED"].includes(row.status)) throw new ApiError(409, "ERR_STATE_002", "The application changed status; raise a new ticket");

  const rows: Array<Record<string, unknown>> = [];
  for (const [field, raw] of Object.entries(b.data.changes)) {
    if (!(t.editable_fields as string[]).includes(field)) throw new ApiError(403, "ERR_AUTH_020", `You are not allowed to edit ${field} on this ticket`);
    const v = validateField(field, raw);
    if (!v.ok) throw new ApiError(400, "ERR_VALID_034", `${field}: ${v.error}`);
    const old = fromColumn(row[field]);
    if (old === v.value) continue; // unchanged
    rows.push({ application_no: row.application_no, field, old_value: old, new_value: v.value, changed_by: u.id, ticket_id: id, review_status: "pending" });
  }
  if (!rows.length) throw new ApiError(400, "ERR_VALID_035", "Nothing was changed");

  const { error } = await supabase.from("registration_changes").insert(rows);
  if (error) throw new ApiError(503, "ERR_DB_004", "Please try again shortly");
  await supabase.from("edit_tickets").update({ status: "edited", user_rejection_reason: null }).eq("id", id);
  await setStatus(kind, row, "USER_REVIEW_PENDING", u, `Changes proposed under ticket ${id}`, { prev_status: row.status }, req.ip);
  await audit({ actorId: u.id, actorRole: u.role, action: "ticket.edit", target: row.application_no, oldValue: rows.map((r) => ({ f: r.field, v: r.old_value })), newValue: rows.map((r) => ({ f: r.field, v: r.new_value })), ip: req.ip });
  await notifyUser(row.user_id, "Please review changes to your application", [
    `Hello ${row.first_name},`, `Some details on application ${row.application_no} were corrected by our team. Please review the old and new values and accept or reject them.`,
  ]);
  res.json({ ok: true, changed: rows.length });
}));
