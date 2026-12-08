import { Router } from "express";
import { z } from "zod";
import { supabase } from "../supabase.js";
import { ApiError, asyncH } from "../http.js";
import { authenticate, hasPerm, requireActive, requireStaff } from "../auth.js";
import type { Module } from "../auth.js";
import { audit } from "../audit.js";
import { isMaintenance } from "../settings.js";
import {
  ACHIEVEMENTS, ASSOCIATIONS, BANK_PROOF_TYPES, COMPANIES, QUALIFICATIONS, TITLES, WORK_MODES, CALL_PREFS,
  canContentTransition, parseYouTubeId,
} from "../rules.js";

// ---------------- public (no sign-in) ----------------
export const publicRoutes = Router();

publicRoutes.get("/content", asyncH(async (_req, res) => {
  const { data: offers } = await supabase.from("site_content").select("id,title,body,created_at")
    .eq("kind", "offer").eq("status", "enabled").eq("admin_status", "approved").order("created_at", { ascending: false }).limit(5);
  const { data: video } = await supabase.from("site_content").select("id,title,video_id")
    .eq("kind", "video").eq("status", "enabled").eq("admin_status", "approved").order("created_at", { ascending: false }).limit(1);
  res.set("Cache-Control", "public, max-age=60").json({ offers: offers ?? [], video: video?.[0] ?? null });
}));

publicRoutes.get("/catalog", (_req, res) => {
  res.set("Cache-Control", "public, max-age=3600").json({
    titles: TITLES, associations: ASSOCIATIONS, companies: COMPANIES, achievements: ACHIEVEMENTS,
    qualifications: QUALIFICATIONS, bankProofTypes: BANK_PROOF_TYPES, workModes: WORK_MODES, callPreferences: CALL_PREFS,
  });
});

publicRoutes.get("/status", asyncH(async (_req, res) => {
  res.set("Cache-Control", "no-store").json({ maintenance: await isMaintenance() });
}));

// ---------------- staff: offers box (right side) and video box (bottom) ----------------
export const contentRoutes = Router();
contentRoutes.use(authenticate, requireStaff, requireActive);

const KINDS = { offers: { kind: "offer", module: "offers" }, videos: { kind: "video", module: "videos" } } as const;
type KindKey = keyof typeof KINDS;

function kindOf(raw: unknown): { kind: "offer" | "video"; module: Module } {
  const k = KINDS[String(raw) as KindKey];
  if (!k) throw new ApiError(404, "ERR_NOTFOUND_007", "Not found");
  return { kind: k.kind, module: k.module as Module };
}

const payload = (kind: "offer" | "video", raw: unknown) => {
  if (kind === "offer") {
    const b = z.object({ title: z.string().trim().max(80).optional(), body: z.string().trim().min(5).max(500) }).safeParse(raw);
    if (!b.success) throw new ApiError(400, "ERR_VALID_070", "Write the offer text (5-500 characters, plain text)");
    return { title: b.data.title ?? null, body: b.data.body, video_id: null as string | null };
  }
  const b = z.object({ title: z.string().trim().max(80).optional(), url: z.string().trim().max(300) }).safeParse(raw);
  const id = b.success ? parseYouTubeId(b.data.url) : null;
  if (!b.success || !id) throw new ApiError(400, "ERR_VALID_071", "Paste a valid https YouTube link");
  return { title: b.data.title ?? null, body: null as string | null, video_id: id };
};

contentRoutes.get("/:type", asyncH(async (req, res) => {
  const u = req.user!;
  const { kind, module } = kindOf(req.params.type);
  if (!hasPerm(u, module, "view")) throw new ApiError(403, "ERR_AUTH_014", "You do not have permission for this action");
  let q = supabase.from("site_content").select("*").eq("kind", kind).order("created_at", { ascending: false }).limit(100);
  if (u.role !== "super_admin") q = q.eq("manager_id", u.id); // a manager sees only their own items
  const { data } = await q;
  const ids = [...new Set((data ?? []).map((r) => r.manager_id))];
  const { data: people } = ids.length ? await supabase.from("profiles").select("id,email,full_name").in("id", ids) : { data: [] as any[] };
  const by = new Map<string, any>((people ?? []).map((p: any) => [p.id, p] as [string, any]));
  res.json({ items: (data ?? []).map((r) => ({ ...r, manager: by.get(r.manager_id) ?? null })) });
}));

contentRoutes.post("/:type", asyncH(async (req, res) => {
  const u = req.user!;
  const { kind, module } = kindOf(req.params.type);
  if (u.role !== "manager" || !hasPerm(u, module, "create")) throw new ApiError(403, "ERR_AUTH_014", "Only managers publish content");
  const p = payload(kind, req.body);
  const { data, error } = await supabase.from("site_content").insert({ kind, manager_id: u.id, ...p }).select("id").single();
  if (error || !data) throw new ApiError(503, "ERR_DB_004", "Please try again shortly");
  await audit({ actorId: u.id, actorRole: u.role, action: `content.${kind}.create`, target: data.id, newValue: p, ip: req.ip });
  res.status(201).json({ id: data.id });
}));

async function mine(u: { id: string }, kind: string, id: unknown) {
  const uid = z.string().uuid().safeParse(id);
  if (!uid.success) throw new ApiError(404, "ERR_NOTFOUND_007", "Not found");
  const { data } = await supabase.from("site_content").select("*").eq("id", uid.data).eq("kind", kind).eq("manager_id", u.id).maybeSingle();
  if (!data) throw new ApiError(404, "ERR_NOTFOUND_007", "Not found");
  return data;
}

// Editable only while Pending (before it has ever been shown).
contentRoutes.put("/:type/:id", asyncH(async (req, res) => {
  const u = req.user!;
  const { kind, module } = kindOf(req.params.type);
  if (u.role !== "manager" || !hasPerm(u, module, "edit")) throw new ApiError(403, "ERR_AUTH_014", "Only managers edit their content");
  const row = await mine(u, kind, req.params.id);
  if (row.status !== "pending" || row.ever_enabled) throw new ApiError(409, "ERR_STATE_011", "This item can no longer be edited");
  const p = payload(kind, req.body);
  await supabase.from("site_content").update({ ...p, admin_status: "pending", updated_at: new Date().toISOString() }).eq("id", row.id);
  await audit({ actorId: u.id, actorRole: u.role, action: `content.${kind}.edit`, target: row.id, oldValue: { body: row.body, video_id: row.video_id }, newValue: p, ip: req.ip });
  res.json({ ok: true });
}));

// Enable / disable. Enabled items still need Super Admin approval before the public sees them.
contentRoutes.post("/:type/:id/status", asyncH(async (req, res) => {
  const u = req.user!;
  const { kind, module } = kindOf(req.params.type);
  if (u.role !== "manager" || !hasPerm(u, module, "publish")) throw new ApiError(403, "ERR_AUTH_014", "Only managers publish content");
  const to = z.enum(["enabled", "disabled"]).safeParse(req.body?.to);
  const row = await mine(u, kind, req.params.id);
  if (!to.success || !canContentTransition(row.status, to.data)) throw new ApiError(409, "ERR_STATE_011", "That change is not allowed");
  await supabase.from("site_content").update({ status: to.data, ever_enabled: row.ever_enabled || to.data === "enabled", updated_at: new Date().toISOString() }).eq("id", row.id);
  await audit({ actorId: u.id, actorRole: u.role, action: `content.${kind}.${to.data}`, target: row.id, oldValue: { status: row.status }, newValue: { status: to.data }, ip: req.ip });
  res.json({ ok: true });
}));

// Cannot be deleted once enabled.
contentRoutes.delete("/:type/:id", asyncH(async (req, res) => {
  const u = req.user!;
  const { kind } = kindOf(req.params.type);
  if (u.role !== "manager") throw new ApiError(403, "ERR_AUTH_014", "Only managers manage their content");
  const row = await mine(u, kind, req.params.id);
  if (row.ever_enabled || row.status !== "pending") throw new ApiError(409, "ERR_STATE_011", "Enabled items cannot be deleted. Disable them instead.");
  await supabase.from("site_content").delete().eq("id", row.id);
  await audit({ actorId: u.id, actorRole: u.role, action: `content.${kind}.delete`, target: row.id, ip: req.ip });
  res.json({ ok: true });
}));

// Super Admin: approve / reject / keep pending, and may edit the text or replace the link.
contentRoutes.post("/:type/:id/review", asyncH(async (req, res) => {
  const u = req.user!;
  const { kind } = kindOf(req.params.type);
  if (u.role !== "super_admin") throw new ApiError(403, "ERR_AUTH_014", "Only a Super Admin reviews content");
  const id = z.string().uuid().safeParse(req.params.id);
  const d = z.enum(["approved", "rejected", "pending"]).safeParse(req.body?.decision);
  if (!id.success || !d.success) throw new ApiError(400, "ERR_VALID_072", "Choose a decision");
  const { data: row } = await supabase.from("site_content").select("*").eq("id", id.data).eq("kind", kind).maybeSingle();
  if (!row) throw new ApiError(404, "ERR_NOTFOUND_007", "Not found");
  const patch: Record<string, unknown> = {
    admin_status: d.data, admin_note: z.string().trim().max(200).optional().parse(req.body?.note) ?? null,
    approved_by: d.data === "approved" ? u.id : null, approved_at: d.data === "approved" ? new Date().toISOString() : null, updated_at: new Date().toISOString(),
  };
  if (req.body?.body !== undefined || req.body?.url !== undefined) Object.assign(patch, payload(kind, kind === "offer" ? { title: row.title, body: req.body.body ?? row.body } : { title: row.title, url: req.body.url }));
  await supabase.from("site_content").update(patch).eq("id", row.id);
  await audit({ actorId: u.id, actorRole: u.role, action: `content.${kind}.review`, target: row.id, oldValue: { admin_status: row.admin_status }, newValue: { decision: d.data }, ip: req.ip });
  res.json({ ok: true });
}));
