import { supabase } from "./supabase.js";
import { ApiError } from "./http.js";
import { audit } from "./audit.js";
import { decryptData } from "./crypto.js";
import { APP_NO_RE, canTransition, maskTail } from "./rules.js";
import { hasPerm } from "./auth.js";
import type { AuthUser } from "./auth.js";

export type Kind = "agent" | "customer";
export const TABLE = { agent: "agent_registrations", customer: "customer_registrations" } as const;
export type AppRow = Record<string, any> & { id: string; application_no: string; status: string; version: number; user_id: string };

export const fullName = (r: Record<string, any>) => `${r.first_name} ${r.last_name}`;

export async function loadApp(appNo: string): Promise<{ kind: Kind; row: AppRow }> {
  if (!APP_NO_RE.test(appNo)) throw new ApiError(404, "ERR_NOTFOUND_003", "Application not found");
  const kind: Kind = appNo.startsWith("AGT-") ? "agent" : "customer";
  const { data } = await supabase.from(TABLE[kind]).select("*").eq("application_no", appNo).maybeSingle();
  if (!data) throw new ApiError(404, "ERR_NOTFOUND_003", "Application not found");
  return { kind, row: data as AppRow };
}

export async function loadAppOfUser(uid: string): Promise<{ kind: Kind; row: AppRow }> {
  for (const kind of ["agent", "customer"] as Kind[]) {
    const { data } = await supabase.from(TABLE[kind]).select("*").eq("user_id", uid).maybeSingle();
    if (data) return { kind, row: data as AppRow };
  }
  throw new ApiError(404, "ERR_NOTFOUND_004", "No application found for this account");
}

type Actor = { id: string; role: string | null } | null;

// The ONLY way a status changes. Checks the state machine and uses optimistic concurrency
// (the version column), so two people clicking at once cannot both win.
export async function setStatus(
  kind: Kind, row: AppRow, to: string, actor: Actor, note: string | null, extra: Record<string, unknown> = {}, ip?: string,
): Promise<void> {
  if (!canTransition(row.status, to)) throw new ApiError(409, "ERR_STATE_002", "That action is not allowed in the current status");
  const { data, error } = await supabase.from(TABLE[kind])
    .update({ ...extra, status: to, version: row.version + 1, status_updated_at: new Date().toISOString() })
    .eq("id", row.id).eq("version", row.version).select("id");
  if (error) throw new ApiError(503, "ERR_DB_004", "Please try again shortly");
  if (!data?.length) throw new ApiError(409, "ERR_STATE_001", "Someone else just updated this application. Reload and try again.");
  await supabase.from("registration_status_history").insert({
    application_no: row.application_no, from_status: row.status, to_status: to, actor_id: actor?.id ?? null, note,
  });
  await audit({
    actorId: actor?.id ?? null, actorRole: actor?.role ?? null, action: "app.status", target: row.application_no,
    oldValue: { status: row.status }, newValue: { status: to, note }, ip,
  });
}

export async function grantFor(uid: string, appNo: string, purpose: "view" | "approve"): Promise<boolean> {
  const { data } = await supabase.from("application_grants").select("application_no")
    .eq("user_id", uid).eq("purpose", purpose).gt("expires_at", new Date().toISOString());
  return (data ?? []).some((g) => g.application_no === null || g.application_no === appNo);
}

const HIDE = new Set([
  "id", "user_id", "version", "pan_enc", "aadhaar_enc", "account_enc", "pan_number", "account_number", "consent_at",
  "clerk_id", "clerk_locked_until", "prev_status", "edit_allowed_fields", "l1_by", "l1_at", "l2_by", "l2_at",
  "status_updated_at", "pan_last4", "aadhaar_last4", "account_last4",
]);
const open = (blob: string | null) => { if (!blob) return null; try { return decryptData(blob); } catch { return null; } };

// Turns a database row into what may be shown. Sensitive numbers are masked unless `reveal` is true.
export function serialize(kind: Kind, row: AppRow, reveal: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) if (!HIDE.has(k)) out[k] = v;
  if (kind === "agent") {
    const pan = reveal ? open(row.pan_enc) : null;
    const aad = reveal ? open(row.aadhaar_enc) : null;
    const acc = reveal ? open(row.account_enc) : null;
    out.pan = row.pan_enc ? pan ?? maskTail(null, row.pan_last4) : null;
    out.aadhaar = row.aadhaar_enc ? (aad ? `${aad.slice(0, 4)} ${aad.slice(4, 8)} ${aad.slice(8)}` : `XXXX XXXX ${row.aadhaar_last4}`) : null;
    out.account_number = row.account_enc ? acc ?? maskTail(null, row.account_last4) : null;
  }
  return out;
}

// What the signed-in staff member may do next on this application. The UI only renders these buttons;
// every route re-checks the same rules.
export function actionsFor(u: AuthUser, row: AppRow, o: { openFlags: number; approveGrant: boolean }): string[] {
  const a: string[] = [];
  const s = row.status;
  const role = u.role;
  const lockValid = !!row.clerk_id && !!row.clerk_locked_until && new Date(row.clerk_locked_until).getTime() > Date.now();
  const mine = lockValid && row.clerk_id === u.id;

  if (role === "clerk" && hasPerm(u, "verification", "approve") && s === "CLERK_VERIFICATION_PENDING") {
    if (!lockValid) a.push("claim");
    if (mine) { a.push("flag"); a.push(o.openFlags > 0 ? "return" : "verify"); }
  }
  const canApprove = hasPerm(u, "registrations", "approve");
  const canEdit = hasPerm(u, "registrations", "edit");
  const l1 = (role === "supervisor" || role === "super_admin") && canApprove &&
    (s === "L1_PENDING" || (s === "CLERK_VERIFICATION_PENDING" && (role === "super_admin" || o.approveGrant)));
  const l2 = (role === "manager" || role === "super_admin") && canApprove && s === "L2_PENDING";
  if (l1) a.push("approve_l1");
  if (l2) a.push("approve_l2");
  if (l1 || l2) a.push("reject");

  if (canEdit && role === "super_admin" && ["CLERK_VERIFICATION_PENDING", "L1_PENDING", "L2_PENDING", "KYC_PENDING"].includes(s)) a.push("allow_edit");
  if (canEdit && role === "supervisor" && ["CLERK_VERIFICATION_PENDING", "L1_PENDING"].includes(s)) a.push("allow_edit");
  if (canEdit && role === "supervisor" && ["L2_PENDING", "APPROVED"].includes(s)) a.push("raise_ticket");

  if (canApprove && (role === "manager" || role === "super_admin")) {
    if (s === "L2_PENDING") a.push("hold_kyc");
    if (["L2_PENDING", "APPROVED", "KYC_PENDING"].includes(s)) a.push("block");
    if (s === "KYC_PENDING" || s === "BLOCKED") a.push("restore");
  }
  return a;
}
