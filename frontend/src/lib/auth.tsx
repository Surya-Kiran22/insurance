import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, apiBlob, apiUpload, ApiFailure } from "./api";

export type Session = { access_token: string; refresh_token: string; expires_at?: number };
export type Me = {
  id: string; email: string; fullName: string | null; kind: "staff" | "customer" | "agent"; role: string | null; status: string;
  mustChangePassword: boolean; perms: string[]; ip: string;
};
export type LoginStep =
  | { step: "session"; session: Session }
  | { step: "mfa_required"; ticket: string }
  | { step: "mfa_setup"; ticket: string };

type Ctx = {
  me: Me | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<LoginStep>;
  userLogin: (email: string, password: string) => Promise<void>;
  mfaSetup: (ticket: string) => Promise<{ secret: string; uri: string }>;
  mfaEnable: (ticket: string, code: string) => Promise<void>;
  mfaVerify: (ticket: string, code: string) => Promise<void>;
  logout: (reason?: string) => Promise<void>;
  refreshMe: () => Promise<void>;
  authed: <T>(path: string, init?: RequestInit) => Promise<T>;
  authedBlob: (path: string) => Promise<Blob>;
  authedUpload: <T>(path: string, blob: Blob, headers: Record<string, string>) => Promise<T>;
  can: (module: string, action: string) => boolean;
};

const AuthCtx = createContext<Ctx | null>(null);
const KEY = "ins_session";
const STAFF_IDLE_MS = 15 * 60_000;
const USER_IDLE_MS = 60 * 60_000;

// sessionStorage: cleared when the tab closes. Web storage is readable by any injected script,
// which is why the app has a strict CSP and never renders raw HTML.
const read = (): Session | null => { try { return JSON.parse(sessionStorage.getItem(KEY) ?? "null"); } catch { return null; } };
const write = (s: Session | null) => { try { s ? sessionStorage.setItem(KEY, JSON.stringify(s)) : sessionStorage.removeItem(KEY); } catch { /* storage blocked */ } };

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const session = useRef<Session | null>(read());

  const clear = useCallback(() => { session.current = null; write(null); setMe(null); }, []);
  const bearer = () => ({ Authorization: `Bearer ${session.current?.access_token ?? ""}` });

  const refresh = useCallback(async (): Promise<boolean> => {
    const rt = session.current?.refresh_token;
    if (!rt) return false;
    try {
      const r = await api<{ session: Session }>("/api/auth/refresh", { method: "POST", body: JSON.stringify({ refresh_token: rt }) }, 0);
      session.current = r.session; write(r.session);
      return true;
    } catch { return false; }
  }, []);

  // Runs a request with the token; on a 401 it refreshes once and retries.
  const withAuth = useCallback(async <T,>(fn: (h: Record<string, string>) => Promise<T>): Promise<T> => {
    try { return await fn(bearer()); }
    catch (e) {
      if (e instanceof ApiFailure && e.status === 401) {
        if (await refresh()) return fn(bearer());
        clear();
      }
      throw e;
    }
  }, [refresh, clear]);

  const authed = useCallback(<T,>(path: string, init: RequestInit = {}) =>
    withAuth((h) => api<T>(path, { ...init, headers: { ...(init.headers ?? {}), ...h } }, 0)), [withAuth]);
  const authedBlob = useCallback((path: string) => withAuth((h) => apiBlob(path, h)), [withAuth]);
  const authedUpload = useCallback(<T,>(path: string, blob: Blob, headers: Record<string, string>) =>
    withAuth((h) => apiUpload<T>(path, blob, { ...headers, ...h })), [withAuth]);

  const refreshMe = useCallback(async () => {
    if (!session.current) { setMe(null); return; }
    try { setMe(await authed<Me>("/api/auth/me")); } catch { setMe(null); }
  }, [authed]);

  useEffect(() => { refreshMe().finally(() => setLoading(false)); }, [refreshMe]);

  const finish = async (s: Session) => { session.current = s; write(s); await refreshMe(); };

  const login: Ctx["login"] = async (email, password) => {
    const r = await api<LoginStep>("/api/auth/staff-login", { method: "POST", body: JSON.stringify({ email, password }) }, 0);
    if (r.step === "session") await finish(r.session);
    return r;
  };
  const userLogin: Ctx["userLogin"] = async (email, password) => {
    const r = await api<{ session: Session }>("/api/auth/user-login", { method: "POST", body: JSON.stringify({ email, password }) }, 0);
    await finish(r.session);
  };
  const mfaSetup: Ctx["mfaSetup"] = (ticket) => api("/api/auth/mfa/setup", { method: "POST", body: JSON.stringify({ ticket }) }, 0);
  const mfaEnable: Ctx["mfaEnable"] = async (ticket, code) => {
    const r = await api<{ session: Session }>("/api/auth/mfa/enable", { method: "POST", body: JSON.stringify({ ticket, code }) }, 0);
    await finish(r.session);
  };
  const mfaVerify: Ctx["mfaVerify"] = async (ticket, code) => {
    const r = await api<{ session: Session }>("/api/auth/mfa/verify", { method: "POST", body: JSON.stringify({ ticket, code }) }, 0);
    await finish(r.session);
  };

  const logout = useCallback(async (reason?: string) => {
    try { if (session.current) await api("/api/auth/logout", { method: "POST", headers: bearer() }, 0); } catch { /* ignore */ }
    clear();
    if (reason) { try { sessionStorage.setItem("ins_logout_reason", reason); } catch { /* ignore */ } }
  }, [clear]);

  // Idle timeout: 15 minutes for staff, 60 for applicants. Any activity resets it.
  useEffect(() => {
    if (!me) return;
    const ms = me.kind === "staff" ? STAFF_IDLE_MS : USER_IDLE_MS;
    let t = setTimeout(() => void logout("idle"), ms);
    const reset = () => { clearTimeout(t); t = setTimeout(() => void logout("idle"), ms); };
    const evs = ["mousemove", "keydown", "click", "touchstart", "scroll"] as const;
    evs.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    return () => { clearTimeout(t); evs.forEach((e) => window.removeEventListener(e, reset)); };
  }, [me, logout]);

  const can = useCallback(
    (m: string, a: string) => !!me && me.kind === "staff" && (me.role === "super_admin" || me.perms.includes(`${m}:${a}`)),
    [me],
  );

  const value = useMemo<Ctx>(
    () => ({ me, loading, login, userLogin, mfaSetup, mfaEnable, mfaVerify, logout, refreshMe, authed, authedBlob, authedUpload, can }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [me, loading, logout, refreshMe, authed, authedBlob, authedUpload, can],
  );
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export function useAuth(): Ctx {
  const c = useContext(AuthCtx);
  if (!c) throw new Error("useAuth outside AuthProvider");
  return c;
}
