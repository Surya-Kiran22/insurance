import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { config } from "./config.js";

const mfaKey = Buffer.from(config.MFA_ENC_KEY, "hex");
const dataKey = Buffer.from(config.DATA_ENC_KEY, "hex");

// AES-256-GCM. Output: iv.tag.ciphertext (base64 parts).
function seal(key: Buffer, plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString("base64")).join(".");
}
function open(key: Buffer, blob: string): string {
  const [iv, tag, enc] = blob.split(".").map((p) => Buffer.from(p, "base64"));
  const d = createDecipheriv("aes-256-gcm", key, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
}

export const encrypt = (s: string) => seal(mfaKey, s); // staff MFA secrets
export const decrypt = (s: string) => open(mfaKey, s);
export const encryptData = (s: string) => seal(dataKey, s); // PAN / Aadhaar / account numbers
export const decryptData = (s: string) => open(dataKey, s);

// Short-lived signed tickets. `purpose` stops a ticket for one step being replayed in another
// (for example a login ticket used as an email-verification link).
export function signTicket(payload: { uid: string; email: string }, ttlMs = 5 * 60_000, purpose = "login"): string {
  const body = Buffer.from(JSON.stringify({ ...payload, p: purpose, exp: Date.now() + ttlMs })).toString("base64url");
  const sig = createHmac("sha256", config.TICKET_SECRET).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifyTicket(ticket: string, purpose = "login"): { uid: string; email: string } | null {
  const [body, sig] = String(ticket).split(".");
  if (!body || !sig) return null;
  const expected = createHmac("sha256", config.TICKET_SECRET).update(body).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (typeof p.exp !== "number" || p.exp < Date.now() || p.p !== purpose) return null;
    return { uid: p.uid, email: p.email };
  } catch {
    return null;
  }
}
