import express, { Router } from "express";
import type { NextFunction, Request, Response } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { supabase } from "../supabase.js";
import { ApiError, asyncH } from "../http.js";
import { authenticate } from "../auth.js";
import { audit } from "../audit.js";
import { emailOf, enqueue, appUrl } from "../email.js";
import { TABLE, loadAppOfUser, serialize, setStatus } from "../core.js";
import { DOC_TYPES, fromColumn, isApplicantOnly, toColumn, validateField } from "../rules.js";
import { maskedForLog, sensitiveColumns } from "../sensitive.js";
import { processUpload, removeDocs, storeDoc } from "../upload.js";

// Customer / agent portal: every route works only on the signed-in person's own application.
export const meRoutes = Router();
meRoutes.use(authenticate, (req: Request, _res: Response, next: NextFunction) =>
  req.user && req.user.kind !== "staff" ? next() : next(new ApiError(403, "ERR_AUTH_011", "Access denied")));

const uploadLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 30, standardHeaders: true, legacyHeaders: false });
const rawFile = express.raw({ type: ["image/jpeg", "image/png", "application/pdf"], limit: "5mb" });

const allowedFields = (row: { status: string; edit_allowed_fields?: string[] }) =>
  row.status === "CHANGES_REQUESTED" ? (row.edit_allowed_fields ?? []) : [];

meRoutes.get("/registration", asyncH(async (req, res) => {
  const { kind, row } = await loadAppOfUser(req.user!.id);
  const [flags, pending, docs] = await Promise.all([
    supabase.from("clerk_flags").select("id,field,message,resolved,created_at").eq("application_no", row.application_no).order("id"),
    supabase.from("registration_changes").select("id,field,old_value,new_value,ticket_id").eq("application_no", row.application_no).eq("review_status", "pending"),
    supabase.from("registration_documents").select("doc_type").eq("registration_id", row.id),
  ]);
  res.json({
    application_no: row.application_no, kind, status: row.status, rejection_reason: row.rejection_reason ?? null,
    fields: serialize(kind, row, false),
    editable: allowedFields(row),
    flags: flags.data ?? [], pendingChanges: pending.data ?? [],
    documents: (docs.data ?? []).map((d) => d.doc_type),
  });
}));

// Applicant corrects ONLY the fields that were flagged / opened for editing.
meRoutes.put("/registration", asyncH(async (req, res) => {
  const u = req.user!;
  const { kind, row } = await loadAppOfUser(u.id);
  const allowed = allowedFields(row);
  const b = z.object({ changes: z.record(z.string(), z.string()) }).safeParse(req.body);
  if (!b.success || !Object.keys(b.data.changes).length) throw new ApiError(400, "ERR_VALID_040", "Nothing to save");

  const update: Record<string, unknown> = {};
  const log: Array<Record<string, unknown>> = [];
  for (const [field, raw] of Object.entries(b.data.changes)) {
    if (!allowed.includes(field)) throw new ApiError(403, "ERR_AUTH_021", "You can only change the items marked for correction");
    const v = validateField(field, raw);
    if (!v.ok) throw new ApiError(400, "ERR_VALID_041", `${field}: ${v.error}`);
    if (isApplicantOnly(field)) {
      // Sensitive numbers: stored encrypted; the change log keeps only "ending NNNN", never the number.
      Object.assign(update, sensitiveColumns(field, v.value));
      log.push({ application_no: row.application_no, field, old_value: "(previous value kept private)", new_value: maskedForLog(v.value), changed_by: u.id, review_status: "accepted", reviewed_at: new Date().toISOString() });
      continue;
    }
    update[field] = toColumn(field, v.value);
    log.push({ application_no: row.application_no, field, old_value: fromColumn(row[field]), new_value: v.value, changed_by: u.id, review_status: "accepted", reviewed_at: new Date().toISOString() });
  }
  const { data, error } = await supabase.from(TABLE[kind]).update({ ...update, version: row.version + 1 })
    .eq("id", row.id).eq("version", row.version).eq("status", "CHANGES_REQUESTED").select("id");
  if (error) throw new ApiError(503, "ERR_DB_004", "Please try again shortly");
  if (!data?.length) throw new ApiError(409, "ERR_STATE_001", "Your application was just updated. Reload and try again.");
  await supabase.from("registration_changes").insert(log);
  await supabase.from("clerk_flags").update({ resolved: true, resolved_by: u.id, resolved_at: new Date().toISOString() })
    .eq("application_no", row.application_no).eq("resolved", false).in("field", Object.keys(b.data.changes));
  await audit({ actorId: u.id, actorRole: u.kind, action: "user.correct", target: row.application_no, oldValue: log.map((l) => ({ f: l.field, v: l.old_value })), newValue: log.map((l) => ({ f: l.field, v: l.new_value })), ip: req.ip });
  res.json({ ok: true });
}));

// Re-upload a document that was flagged.
meRoutes.post("/upload", uploadLimiter, rawFile, asyncH(async (req, res) => {
  const u = req.user!;
  const docType = String(req.header("x-doc-type") ?? "");
  if (!(DOC_TYPES as readonly string[]).includes(docType)) throw new ApiError(400, "ERR_UPLOAD_001", "Unknown document type");
  const { kind, row } = await loadAppOfUser(u.id);
  if (kind !== "agent" || !allowedFields(row).includes(`doc:${docType}`)) throw new ApiError(403, "ERR_AUTH_021", "This document was not marked for correction");

  const processed = await processUpload(Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), docType);
  const path = await storeDoc(processed);
  const { data: old } = await supabase.from("registration_documents").select("id,storage_path").eq("registration_id", row.id).eq("doc_type", docType);
  const { error } = await supabase.from("registration_documents").insert({
    kind, registration_id: row.id, owner_id: u.id, doc_type: docType, storage_path: path,
    mime: processed.mime, size_bytes: processed.bytes.length, blur_score: processed.blur,
  });
  if (error) { await removeDocs([path]); throw new ApiError(503, "ERR_UPLOAD_012", "Could not save the file. Please try again."); }
  if (old?.length) {
    await supabase.from("registration_documents").delete().in("id", old.map((d) => d.id));
    await removeDocs(old.map((d) => d.storage_path));
  }
  await supabase.from("clerk_flags").update({ resolved: true, resolved_by: u.id, resolved_at: new Date().toISOString() })
    .eq("application_no", row.application_no).eq("resolved", false).eq("field", `doc:${docType}`);
  await audit({ actorId: u.id, actorRole: u.kind, action: "user.reupload", target: row.application_no, newValue: { doc_type: docType }, ip: req.ip });
  res.status(201).json({ ok: true });
}));

meRoutes.post("/submit-corrections", asyncH(async (req, res) => {
  const u = req.user!;
  const { kind, row } = await loadAppOfUser(u.id);
  if (row.status !== "CHANGES_REQUESTED") throw new ApiError(409, "ERR_STATE_002", "Nothing to submit right now");
  const { count } = await supabase.from("clerk_flags").select("id", { count: "exact", head: true }).eq("application_no", row.application_no).eq("resolved", false);
  if ((count ?? 0) > 0) throw new ApiError(409, "ERR_STATE_009", "Some marked items are still not corrected");
  await setStatus(kind, row, "CLERK_VERIFICATION_PENDING", { id: u.id, role: u.kind }, "Applicant submitted corrections", { edit_allowed_fields: [] }, req.ip);
  res.json({ ok: true });
}));

// ---------- staff-proposed changes (edit tickets) ----------
meRoutes.post("/changes/accept", asyncH(async (req, res) => {
  const u = req.user!;
  const { kind, row } = await loadAppOfUser(u.id);
  if (row.status !== "USER_REVIEW_PENDING") throw new ApiError(409, "ERR_STATE_002", "There are no changes to review");
  const { data: ch } = await supabase.from("registration_changes").select("id,field,new_value").eq("application_no", row.application_no).eq("review_status", "pending");
  if (!ch?.length) throw new ApiError(409, "ERR_STATE_002", "There are no changes to review");
  const update: Record<string, unknown> = { prev_status: null };
  for (const c of ch) {
    const v = validateField(c.field, c.new_value);
    if (!v.ok) throw new ApiError(409, "ERR_STATE_010", "A proposed value is no longer valid. Please contact support.");
    update[c.field] = toColumn(c.field, v.value);
  }
  // One atomic update: the new values and the move back to the previous status.
  await setStatus(kind, row, row.prev_status ?? "APPROVED", { id: u.id, role: u.kind }, "Applicant accepted the changes", update, req.ip);
  await supabase.from("registration_changes").update({ review_status: "accepted", reviewed_at: new Date().toISOString() }).in("id", ch.map((c) => c.id));
  await supabase.from("edit_tickets").update({ status: "completed" }).eq("application_no", row.application_no).eq("status", "edited");
  res.json({ ok: true });
}));

meRoutes.post("/changes/reject", asyncH(async (req, res) => {
  const u = req.user!;
  const { kind, row } = await loadAppOfUser(u.id);
  const reason = z.string().trim().min(5).max(300).safeParse(req.body?.reason);
  if (!reason.success) throw new ApiError(400, "ERR_VALID_042", "Please write the reason and the correct details (5-300 characters)");
  if (row.status !== "USER_REVIEW_PENDING") throw new ApiError(409, "ERR_STATE_002", "There are no changes to review");
  await supabase.from("registration_changes").update({ review_status: "rejected", review_reason: reason.data, reviewed_at: new Date().toISOString() })
    .eq("application_no", row.application_no).eq("review_status", "pending");
  const { data: t } = await supabase.from("edit_tickets").update({ status: "approved", user_rejection_reason: reason.data })
    .eq("application_no", row.application_no).eq("status", "edited").select("raised_by,approved_by");
  await setStatus(kind, row, row.prev_status ?? "APPROVED", { id: u.id, role: u.kind }, `Applicant rejected the changes: ${reason.data}`, { prev_status: null }, req.ip);
  // Both the supervisor and the manager are told, so the error can be corrected and re-sent.
  for (const uid of new Set([t?.[0]?.raised_by, t?.[0]?.approved_by].filter(Boolean) as string[])) {
    const to = await emailOf(uid);
    if (to) await enqueue(to, `Applicant rejected changes on ${row.application_no}`, [`The applicant rejected the proposed changes. Reason: ${reason.data}`, "Please correct the details and send them again from the Tickets page."], { link: { label: "Open tickets", url: `${appUrl()}/dashboard/tickets` } });
  }
  res.json({ ok: true });
}));

// ---------- privacy requests (DPDP) ----------
meRoutes.post("/data-request", asyncH(async (req, res) => {
  const type = z.enum(["export", "deletion"]).safeParse(req.body?.type);
  if (!type.success) throw new ApiError(400, "ERR_VALID_043", "Choose export or deletion");
  const { count } = await supabase.from("data_requests").select("id", { count: "exact", head: true }).eq("user_id", req.user!.id).eq("type", type.data).eq("status", "open");
  if ((count ?? 0) === 0) await supabase.from("data_requests").insert({ user_id: req.user!.id, type: type.data });
  await audit({ actorId: req.user!.id, actorRole: req.user!.kind, action: `privacy.request.${type.data}`, ip: req.ip });
  res.json({ ok: true });
}));
