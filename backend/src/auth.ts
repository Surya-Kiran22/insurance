import type { NextFunction, Request, Response } from "express";
import { createClient } from "@supabase/supabase-js";
import { config } from "./config.js";
import { supabase } from "./supabase.js";
import { ApiError } from "./http.js";

export type StaffRole = "super_admin" | "manager" | "supervisor" | "clerk";
export const MODULES = ["registrations", "verification", "staff", "offers", "videos", "audit", "exports"] as const;
export const ACTIONS = ["view", "create", "edit", "approve", "export", "publish"] as const;
export type Module = (typeof MODULES)[number];
export type Action = (typeof ACTIONS)[number];

export interface AuthUser {
  id: string;
  email: string;
  fullName: string | null;
  kind: string;
  role: StaffRole | null;
  status: string;
  reportingManagerId: string | null;
  supervisorId: string | null;
  mustChangePassword: boolean;
  perms: Set<string>; // "module:action"
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

// Fresh client per call: sign-in must never share state between users.
export const anonClient = () =>
  createClient(config.SUPABASE_URL, config.SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

const TTL = 30_000;
const tokenCache = new Map<string, { uid: string; exp: number }>();
const userCache = new Map<string, { user: AuthUser; exp: number }>();

export const invalidateUser = (uid: string) => userCache.delete(uid);

export async function loadUser(uid: string): Promise<AuthUser | null> {
  const hit = userCache.get(uid);
  if (hit && hit.exp > Date.now()) return hit.user;

  const { data: p } = await supabase
    .from("profiles")
    .select("id,email,full_name,kind,staff_role,status,reporting_manager_id,supervisor_id,must_change_password")
    .eq("id", uid)
    .maybeSingle();
  if (!p) return null;

  const { data: perms } = await supabase
    .from("user_permissions")
    .select("module,action,expires_at")
    .eq("user_id", uid);
  const now = Date.now();
  const set = new Set<string>();
  for (const r of perms ?? []) {
    if (!r.expires_at || new Date(r.expires_at).getTime() > now) set.add(`${r.module}:${r.action}`);
  }

  const user: AuthUser = {
    id: p.id,
    email: p.email ?? "",
    fullName: p.full_name,
    kind: p.kind,
    role: p.staff_role,
    status: p.status,
    reportingManagerId: p.reporting_manager_id,
    supervisorId: p.supervisor_id,
    mustChangePassword: p.must_change_password,
    perms: set,
  };
  if (userCache.size > 5000) userCache.clear();
  userCache.set(uid, { user, exp: now + TTL });
  return user;
}

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    const h = req.headers.authorization ?? "";
    const token = h.startsWith("Bearer ") ? h.slice(7) : "";
    if (!token) throw new ApiError(401, "ERR_AUTH_010", "Please sign in");

    const c = tokenCache.get(token);
    let uid: string;
    if (c && c.exp > Date.now()) {
      uid = c.uid;
    } else {
      const { data, error } = await supabase.auth.getUser(token);
      if (error || !data.user) throw new ApiError(401, "ERR_AUTH_010", "Session expired. Please sign in again.");
      const id: string = data.user.id;
      uid = id;
      if (tokenCache.size > 5000) tokenCache.clear();
      tokenCache.set(token, { uid: id, exp: Date.now() + TTL });
    }

    const user = await loadUser(uid);
    if (!user || user.status === "blocked" || user.status === "rejected") {
      throw new ApiError(401, "ERR_AUTH_010", "Session expired. Please sign in again.");
    }
    req.user = user;
    next();
  } catch (e) {
    next(e);
  }
}

export function requireStaff(req: Request, _res: Response, next: NextFunction) {
  if (req.user?.kind !== "staff" || !req.user.role) return next(new ApiError(403, "ERR_AUTH_011", "Access denied"));
  next();
}

export function requireActive(req: Request, _res: Response, next: NextFunction) {
  if (req.user?.status !== "active") {
    return next(new ApiError(403, "ERR_AUTH_012", "Your account is pending approval"));
  }
  if (req.user.mustChangePassword) {
    return next(new ApiError(403, "ERR_AUTH_013", "Please change your temporary password first"));
  }
  next();
}

export const hasPerm = (u: AuthUser, m: Module, a: Action) => u.role === "super_admin" || u.perms.has(`${m}:${a}`);

export const requirePerm = (m: Module, a: Action) => (req: Request, _res: Response, next: NextFunction) =>
  req.user && hasPerm(req.user, m, a) ? next() : next(new ApiError(403, "ERR_AUTH_014", "You do not have permission for this action"));

// Default rights given at creation. Super Admin implicitly holds everything.
export const ROLE_DEFAULTS: Record<Exclude<StaffRole, "super_admin">, Array<[Module, Action]>> = {
  manager: [
    ["staff", "view"], ["staff", "create"], ["staff", "edit"], ["staff", "approve"],
    ["registrations", "view"], ["registrations", "approve"], ["registrations", "edit"],
    ["offers", "view"], ["offers", "create"], ["offers", "edit"], ["offers", "publish"],
    ["videos", "view"], ["videos", "create"], ["videos", "edit"], ["videos", "publish"],
  ],
  supervisor: [
    ["staff", "view"], ["staff", "create"], ["staff", "edit"],
    ["registrations", "view"], ["registrations", "approve"], ["registrations", "edit"],
  ],
  clerk: [["registrations", "view"], ["verification", "view"], ["verification", "approve"]],
};
