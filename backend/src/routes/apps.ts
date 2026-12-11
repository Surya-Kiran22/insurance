import { Router } from "express";
import { z } from "zod";
import rateLimit from "express-rate-limit";
import { supabase } from "../supabase.js";
import { ApiError, asyncH } from "../http.js";
import { authenticate, requireActive, requirePerm, requireStaff } from "../auth.js";
import type { AuthUser } from "../auth.js";
import { audit } from "../audit.js";
import { notifyUser } from "../email.js";
import { readDoc } from "../upload.js";
import { TABLE, actionsFor, fullName, grantFor, loadApp, serialize, setStatus } from "../core.js";
import type { AppRow, Kind } from "../core.js";
import { TRANSITIONS, canRevealSensitive, canSeeFull, expandAllowed, validFlagTarget } from "../rules.js";
import type { StaffRole } from "../rules.js";

export const appRoutes = Router();
appRoutes.use(authenticate, requireStaff, requireActive);

const LOCK_MS = 30 * 60_000;
const appNoOf = (req: { params: Record<string, string> }) => String(req.params.appNo);

async function flagsOf(appNo: string) {
  const { data } = await supabase.from("clerk_flags").select("id,field,message,resolved,created_at,resolved_at").eq("application_no", appNo).order("id");
  return data ?? [];
}

// A clerk may only act on an application they have claimed. Each action extends the lock.
async function requireClaim(u: AuthUser, kind: Kind, row: AppRow) {
  const valid = row.clerk_id === u.id && row.clerk_locked_until && new Date(row.clerk_locked_until).getTime() > Date.now();
  if (u.role !== "clerk" || row.status !== "CLERK_VERIFICATION_PENDING" || !valid) {
    throw new ApiError(409, "ERR_STATE_003", "Claim this application first");
  }
  await supabase.from(TABLE[kind]).update({ clerk_locked_until: new Date(Date.now() + LOCK_MS).toISOString() }).eq("id", row.id);
}

async function openFlagCount(appNo: string) {
  const { count } = await supabase.from("clerk_flags").select("id", { count: "exact", head: true }).eq("application_no", appNo).eq("resolved", false);
  return count ?? 0;
}

// ---------------- list ----------------
const listQuery = z.object({
  status: z.string().refine((s) => s in TRANSITIONS).optional(),
  kind: z.enum(["agent", "customer"]).optional(),
  q: z.string().max(60).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});

appRoutes.get("/", requirePerm("registrations", "view"), asyncH(async (req, res) => {
  const p = listQuery.safeParse(req.query);
  if (!p.success) throw new ApiError(400, "ERR_VALID_020", "Invalid filter");
  const size = 25;
  const kinds: Kind[] = p.data.kind ? [p.data.kind] : ["agent", "customer"];
  const search = (p.data.q ?? "").replace(/[^A-Za-z0-9 -]/g, "").trim(); // safe to embed in the filter string

  const all: Array<{ application_no: string; kind: Kind; name: string; status: string; created_at: string; claimed: boolean }> = [];
  let total = 0;
  for (const kind of kinds) {
    let q = supabase.from(TABLE[kind]).select("application_no,first_name,last_name,status,created_at,clerk_id,clerk_locked_until", { count: "exact" })
      .order("created_at", { ascending: false }).range(0, p.data.page * size - 1);
    if (p.data.status) q = q.eq("status", p.data.status);
    if (search) q = q.or(`application_no.ilike.%${search}%,first_name.ilike.%${search}%,last_name.ilike.%${search}%`);
    const { data, count, error } = await q;
    if (error) throw new ApiError(503, "ERR_DB_004", "Please try again shortly");
    total += count ?? 0;
    for (const r of data ?? []) {
      all.push({
        application_no: r.application_no, kind, name: fullName(r), status: r.status, created_at: r.created_at,
        claimed: !!r.clerk_id && !!r.clerk_locked_until && new Date(r.clerk_locked_until).getTime() > Date.now(),
      });
    }
  }
  all.sort((a, b) => b.created_at.localeCompare(a.created_at));
  res.json({ total, page: p.data.page, pageSize: size, rows: all.slice((p.data.page - 1) * size, p.data.page * size) });
}));

// ---------------- monitor: corrections in progress (supervisors, managers, super admins) ----------------
// Shows only application number, name, kind and status, never personal data.
appRoutes.get("/monitor", requirePerm("registrations", "view"), asyncH(async (req, res) => {
  const role = req.user!.role;
  if (role !== "supervisor" && role !== "manager" && role !== "super_admin") throw new ApiError(403, "ERR_AUTH_017", "Only supervisors and managers can open the monitor");
  const since = new Date(Date.now() - 14 * 86_400_000).toISOString();
  const kindOf = (no: string): Kind => (no.startsWith("AGT-") ? "agent" : "customer");

  // Names and current status for a set of application numbers.
  const lookup = async (nos: string[]) => {
    const info = new Map<string, { name: string; kind: Kind; status: string }>();
    for (const kind of ["agent", "customer"] as Kind[]) {
      const want = nos.filter((n) => kindOf(n) === kind);
      if (!want.length) continue;
      const { data } = await supabase.from(TABLE[kind]).select("application_no,first_name,last_name,status").in("application_no", want);
      for (const r of data ?? []) info.set(r.application_no, { name: fullName(r), kind, status: r.status });
    }
    return info;
  };

  // 1. Waiting for the applicant to correct what the clerk marked.
  const waiting: Array<{ application_no: string; kind: Kind; name: string; since: string; openFlags: number }> = [];
  for (const kind of ["agent", "customer"] as Kind[]) {
    const { data } = await supabase.from(TABLE[kind]).select("application_no,first_name,last_name,status_updated_at")
      .eq("status", "CHANGES_REQUESTED").order("status_updated_at", { ascending: true }).limit(200);
    for (const r of data ?? []) waiting.push({ application_no: r.application_no, kind, name: fullName(r), since: r.status_updated_at, openFlags: 0 });
  }
  if (waiting.length) {
    const { data: fl } = await supabase.from("clerk_flags").select("application_no").eq("resolved", false).in("application_no", waiting.map((w) => w.application_no));
    for (const f of fl ?? []) { const w = waiting.find((x) => x.application_no === f.application_no); if (w) w.openFlags++; }
  }

  // 2. The applicant rejected the team's changes: the supervisor must correct and send them again.
  const { data: rej } = await supabase.from("edit_tickets").select("id,application_no,user_rejection_reason,decided_at,created_at")
    .not("user_rejection_reason", "is", null).eq("status", "approved").order("id", { ascending: false }).limit(200);
  const rejInfo = await lookup((rej ?? []).map((t) => t.application_no));
  const rejectedChanges = (rej ?? []).map((t) => ({
    ticket_id: t.id, application_no: t.application_no, name: rejInfo.get(t.application_no)?.name ?? "", kind: kindOf(t.application_no),
    reason: t.user_rejection_reason, at: t.decided_at ?? t.created_at,
  }));

  // 3. Corrected and sent back by the applicant in the last 14 days, and where each one is now.
  const { data: back } = await supabase.from("registration_status_history").select("application_no,at")
    .eq("note", "Applicant submitted corrections").gte("at", since).order("id", { ascending: false }).limit(300);
  const seen = new Set<string>();
  const latest = (back ?? []).filter((b) => (seen.has(b.application_no) ? false : (seen.add(b.application_no), true)));
  const backInfo = await lookup(latest.map((b) => b.application_no));
  const resubmitted = latest.map((b) => ({
    application_no: b.application_no, kind: kindOf(b.application_no), name: backInfo.get(b.application_no)?.name ?? "",
    status: backInfo.get(b.application_no)?.status ?? "", at: b.at,
  }));

  res.json({ waitingForApplicant: waiting, rejectedChanges, resubmitted });
}));

// ---------------- clerk security events (deterrent logging) ----------------
const eventLimiter = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false });
appRoutes.post("/security-event", eventLimiter, asyncH(async (req, res) => {
  const t = z.enum(["devtools", "tab_hidden", "print", "copy", "shortcut"]).safeParse(req.body?.type);
  if (!t.success) throw new ApiError(400, "ERR_VALID_021", "Unknown event");
  const appNo = typeof req.body?.applicationNo === "string" ? req.body.applicationNo.slice(0, 20) : null;
  await audit({ actorId: req.user!.id, actorRole: req.user!.role, action: `clerk.security.${t.data}`, target: appNo, ip: req.ip });
  res.json({ ok: true });
}));

// ---------------- detail ----------------
appRoutes.get("/:appNo", requirePerm("registrations", "view"), asyncH(async (req, res) => {
  const u = req.user!;
  const { kind, row } = await loadApp(appNoOf(req));
  const [viewGrant, approveGrant, flags, hist] = await Promise.all([
    grantFor(u.id, row.application_no, "view"),
    grantFor(u.id, row.application_no, "approve"),
    flagsOf(row.application_no),
    supabase.from("registration_status_history").select("from_status,to_status,note,at").eq("application_no", row.application_no).order("id"),
  ]);
  const role = u.role as StaffRole;
  const full = canSeeFull(role, row.status, viewGrant);
  const openFlags = flags.filter((f) => !f.resolved).length;

  const out: Record<string, unknown> = {
    application_no: row.application_no, kind, name: fullName(row), status: row.status, created_at: row.created_at,
    restricted: !full, history: hist.data ?? [],
    actions: actionsFor(u, row, { openFlags, approveGrant }),
    claimedByMe: row.clerk_id === u.id && !!row.clerk_locked_until && new Date(row.clerk_locked_until).getTime() > Date.now(),
    rejection_reason: row.rejection_reason ?? null,
  };
  if (full) {
    const reveal = canRevealSensitive(role, row.status) || (viewGrant && role !== "supervisor" && role !== "manager");
    out.fields = serialize(kind, row, reveal);
    out.flags = flags;
    const { data: docs } = await supabase.from("registration_documents").select("id,doc_type,mime,blur_score,verified").eq("registration_id", row.id).order("doc_type");
    out.documents = docs ?? [];
    const { data: tickets } = await supabase.from("edit_tickets").select("id,reason,status,editable_fields,user_rejection_reason,created_at").eq("application_no", row.application_no).order("id");
    out.tickets = tickets ?? [];
    if (reveal) await audit({ actorId: u.id, actorRole: u.role, action: "app.view.sensitive", target: row.application_no, ip: req.ip });
  }
  res.json(out);
}));

// ---------------- clerk: claim / flag / return / verify ----------------
appRoutes.post("/:appNo/claim", requirePerm("verification", "approve"), asyncH(async (req, res) => {
  const u = req.user!;
  if (u.role !== "clerk") throw new ApiError(403, "ERR_AUTH_014", "Only clerks verify applications");
  const { kind, row } = await loadApp(appNoOf(req));
  if (row.status !== "CLERK_VERIFICATION_PENDING") throw new ApiError(409, "ERR_STATE_002", "This application is not waiting for verification");
  const nowIso = new Date().toISOString();
  const { data } = await supabase.from(TABLE[kind])
    .update({ clerk_id: u.id, clerk_locked_until: new Date(Date.now() + LOCK_MS).toISOString() })
    .eq("id", row.id).or(`clerk_id.is.null,clerk_locked_until.lt.${nowIso},clerk_id.eq.${u.id}`).select("id");
  if (!data?.length) throw new ApiError(409, "ERR_STATE_004", "Another clerk is already reviewing this application");
  await audit({ actorId: u.id, actorRole: u.role, action: "clerk.claim", target: row.application_no, ip: req.ip });
  res.json({ ok: true });
}));

appRoutes.post("/:appNo/flags", requirePerm("verification", "approve"), asyncH(async (req, res) => {
  const u = req.user!;
  const { kind, row } = await loadApp(appNoOf(req));
  await requireClaim(u, kind, row);
  const b = z.object({ field: z.string().max(40), message: z.string().trim().min(3).max(200) }).safeParse(req.body);
  if (!b.success || !validFlagTarget(kind, b.data.field)) throw new ApiError(400, "ERR_VALID_022", "Choose a field and describe the problem (3-200 characters)");
  const { error } = await supabase.from("clerk_flags").insert({ application_no: row.application_no, field: b.data.field, message: b.data.message, raised_by: u.id });
  if (error) throw new ApiError(503, "ERR_DB_004", "Please try again shortly");
  await audit({ actorId: u.id, actorRole: u.role, action: "clerk.flag", target: row.application_no, newValue: b.data, ip: req.ip });
  res.status(201).json({ ok: true });
}));

appRoutes.post("/:appNo/flags/:id/resolve", requirePerm("verification", "approve"), asyncH(async (req, res) => {
  const u = req.user!;
  const { kind, row } = await loadApp(appNoOf(req));
  await requireClaim(u, kind, row);
  const id = z.coerce.number().int().positive().parse(req.params.id);
  await supabase.from("clerk_flags").update({ resolved: true, resolved_by: u.id, resolved_at: new Date().toISOString() }).eq("id", id).eq("application_no", row.application_no);
  await audit({ actorId: u.id, actorRole: u.role, action: "clerk.flag.resolve", target: row.application_no, newValue: { id }, ip: req.ip });
  res.json({ ok: true });
}));

appRoutes.post("/:appNo/return", requirePerm("verification", "approve"), asyncH(async (req, res) => {
  const u = req.user!;
  const { kind, row } = await loadApp(appNoOf(req));
  await requireClaim(u, kind, row);
  const open = (await flagsOf(row.application_no)).filter((f) => !f.resolved);
  if (!open.length) throw new ApiError(409, "ERR_STATE_005", "Add at least one flag before returning the application");
  await setStatus(kind, row, "CHANGES_REQUESTED", u, `Returned to applicant with ${open.length} flag(s)`,
    { edit_allowed_fields: expandAllowed(open.map((f) => f.field)), clerk_locked_until: null }, req.ip);
  await notifyUser(row.user_id, "Action needed on your application", [
    `Hello ${row.first_name},`, `We found ${open.length} item(s) that need your attention on application ${row.application_no}. Please sign in to see exactly what to correct.`,
  ]);
  res.json({ ok: true });
}));

appRoutes.post("/:appNo/verify", requirePerm("verification", "approve"), asyncH(async (req, res) => {
  const u = req.user!;
  const { kind, row } = await loadApp(appNoOf(req));
  await requireClaim(u, kind, row);
  if (req.body?.confirmed !== true) throw new ApiError(400, "ERR_VALID_023", "Tick the confirmation that all information is correct");
  if ((await openFlagCount(row.application_no)) > 0) throw new ApiError(409, "ERR_STATE_006", "Resolve all flags first, or return the application to the applicant");
  await setStatus(kind, row, "L1_PENDING", u, "Verified by clerk: all information is correct", { clerk_locked_until: null }, req.ip);
  await supabase.from("registration_documents").update({ verified: true }).eq("registration_id", row.id);
  res.json({ ok: true });
}));

// ---------------- supervisor / manager / super admin ----------------
appRoutes.post("/:appNo/approve", requirePerm("registrations", "approve"), asyncH(async (req, res) => {
  const u = req.user!;
  const { kind, row } = await loadApp(appNoOf(req));
  const acts = actionsFor(u, row, { openFlags: 0, approveGrant: await grantFor(u.id, row.application_no, "approve") });
  const now = new Date().toISOString();
  if (acts.includes("approve_l1")) {
    await setStatus(kind, row, "L2_PENDING", u, "First-level approval", { l1_by: u.id, l1_at: now }, req.ip);
  } else if (acts.includes("approve_l2")) {
    await setStatus(kind, row, "APPROVED", u, "Second-level approval", { l2_by: u.id, l2_at: now }, req.ip);
    await notifyUser(row.user_id, "Your application is approved", [`Hello ${row.first_name},`, `Application ${row.application_no} has been approved.`]);
  } else {
    throw new ApiError(403, "ERR_AUTH_019", "You cannot approve this application right now");
  }
  res.json({ ok: true });
}));

appRoutes.post("/:appNo/reject", requirePerm("registrations", "approve"), asyncH(async (req, res) => {
  const u = req.user!;
  const { kind, row } = await loadApp(appNoOf(req));
  const reason = z.string().trim().min(5).max(300).safeParse(req.body?.reason);
  if (!reason.success) throw new ApiError(400, "ERR_VALID_024", "Give a reason (5-300 characters)");
  const acts = actionsFor(u, row, { openFlags: 0, approveGrant: await grantFor(u.id, row.application_no, "approve") });
  if (!acts.includes("reject")) throw new ApiError(403, "ERR_AUTH_019", "You cannot reject this application right now");
  await setStatus(kind, row, "REJECTED", u, reason.data, { rejection_reason: reason.data }, req.ip);
  await notifyUser(row.user_id, "Update on your application", [`Hello ${row.first_name},`, `Application ${row.application_no} could not be approved. Reason: ${reason.data}`]);
  res.json({ ok: true });
}));

appRoutes.post("/:appNo/allow-edit", requirePerm("registrations", "edit"), asyncH(async (req, res) => {
  const u = req.user!;
  const { kind, row } = await loadApp(appNoOf(req));
  const b = z.object({ fields: z.array(z.string().max(40)).min(1).max(20), note: z.string().trim().max(200).optional() }).safeParse(req.body);
  if (!b.success || b.data.fields.some((f) => !validFlagTarget(kind, f))) throw new ApiError(400, "ERR_VALID_025", "Choose valid fields to open for editing");
  const acts = actionsFor(u, row, { openFlags: 0, approveGrant: false });
  if (!acts.includes("allow_edit")) throw new ApiError(403, "ERR_AUTH_019", "You cannot open this application for editing right now");
  await setStatus(kind, row, "CHANGES_REQUESTED", u, b.data.note ?? "Applicant allowed to edit", { edit_allowed_fields: expandAllowed(b.data.fields) }, req.ip);
  await notifyUser(row.user_id, "You can update your application", [
    `Hello ${row.first_name},`, `You can now correct some details on application ${row.application_no}.${b.data.note ? ` Note: ${b.data.note}` : ""}`,
  ]);
  res.json({ ok: true });
}));

appRoutes.post("/:appNo/hold", requirePerm("registrations", "approve"), asyncH(async (req, res) => {
  const u = req.user!;
  const { kind, row } = await loadApp(appNoOf(req));
  const b = z.object({ to: z.enum(["KYC_PENDING", "BLOCKED", "RESTORE"]), note: z.string().trim().min(3).max(200) }).safeParse(req.body);
  if (!b.success) throw new ApiError(400, "ERR_VALID_026", "Choose an action and give a note");
  const acts = actionsFor(u, row, { openFlags: 0, approveGrant: false });
  const need = b.data.to === "KYC_PENDING" ? "hold_kyc" : b.data.to === "BLOCKED" ? "block" : "restore";
  if (!acts.includes(need)) throw new ApiError(403, "ERR_AUTH_019", "You cannot do that right now");
  const target = b.data.to === "RESTORE" ? row.prev_status ?? "L2_PENDING" : b.data.to;
  await setStatus(kind, row, target, u, b.data.note, { prev_status: b.data.to === "RESTORE" ? null : row.status }, req.ip);
  res.json({ ok: true });
}));

// ---------------- documents: streamed through the API, never as a storage link ----------------
appRoutes.get("/:appNo/documents/:docId/file", requirePerm("registrations", "view"), asyncH(async (req, res) => {
  const u = req.user!;
  const { row } = await loadApp(appNoOf(req));
  const viewGrant = await grantFor(u.id, row.application_no, "view");
  if (!canSeeFull(u.role as StaffRole, row.status, viewGrant)) throw new ApiError(403, "ERR_AUTH_016", "You cannot open documents for this application");

  const docId = z.string().uuid().safeParse(req.params.docId);
  if (!docId.success) throw new ApiError(404, "ERR_NOTFOUND_005", "Document not found");
  const { data: doc } = await supabase.from("registration_documents").select("storage_path,mime,doc_type").eq("id", docId.data).eq("registration_id", row.id).maybeSingle();
  if (!doc) throw new ApiError(404, "ERR_NOTFOUND_005", "Document not found");

  // Anomaly guard: at most 200 document views per person per hour.
  const { count } = await supabase.from("audit_log").select("id", { count: "exact", head: true })
    .eq("actor_id", u.id).eq("action", "doc.view").gte("at", new Date(Date.now() - 3600_000).toISOString());
  if ((count ?? 0) >= 200) {
    await audit({ actorId: u.id, actorRole: u.role, action: "doc.view.rate_limited", target: row.application_no, ip: req.ip });
    throw new ApiError(429, "ERR_RATE_002", "Too many documents opened this hour. Please contact a Super Admin.");
  }
  const bytes = await readDoc(doc.storage_path);
  await audit({ actorId: u.id, actorRole: u.role, action: "doc.view", target: row.application_no, newValue: { doc_type: doc.doc_type }, ip: req.ip });
  res.set({
    "Content-Type": doc.mime, "Cache-Control": "no-store, max-age=0", "X-Content-Type-Options": "nosniff",
    "Content-Disposition": 'inline; filename="document"',
  }).send(bytes);
}));
