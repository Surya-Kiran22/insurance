import { supabase } from "./supabase.js";
import { sendMail } from "./mailer.js";
import { config } from "./config.js";
import { signTicket } from "./crypto.js";

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export const appUrl = () => config.FRONTEND_ORIGIN.split(",")[0].trim().replace(/^["']|["']$/g, "").replace(/\/+$/, "");

function html(lines: string[], link?: { label: string; url: string }) {
  const p = lines.map((l) => `<p style="margin:0 0 14px">${esc(l)}</p>`).join("");
  const a = link
    ? `<p><a href="${esc(link.url)}" style="background:#1e3a8a;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;display:inline-block">${esc(link.label)}</a></p>`
    : "";
  return `<div style="font-family:Arial,sans-serif;font-size:15px;color:#0f172a;max-width:560px">${p}${a}</div>`;
}

// Everything is queued: a slow or failing SMTP server can never slow down or break a request.
export async function enqueue(
  to: string, subject: string, lines: string[], opts: { priority?: number; link?: { label: string; url: string } } = {},
): Promise<void> {
  const text = lines.join("\n\n") + (opts.link ? `\n\n${opts.link.label}: ${opts.link.url}` : "");
  const { error } = await supabase.from("email_queue").insert({
    to_email: to, subject, body_text: text, body_html: html(lines, opts.link), priority: opts.priority ?? 5,
  });
  if (error) console.error("EMAIL ENQUEUE FAILED", error.message);
}

export async function sendVerification(uid: string, email: string, name: string) {
  const token = signTicket({ uid, email }, 48 * 3600_000, "verify");
  await enqueue(email, "Verify your email address", [`Hello ${name},`, "Please confirm your email to activate your account. The link is valid for 48 hours."], {
    priority: 0, link: { label: "Verify email", url: `${appUrl()}/verify-email?token=${encodeURIComponent(token)}` },
  });
}

export async function emailOf(uid: string | null | undefined): Promise<string | null> {
  if (!uid) return null;
  const { data } = await supabase.from("profiles").select("email").eq("id", uid).maybeSingle();
  return data?.email ?? null;
}

export async function notifyUser(uid: string, subject: string, lines: string[], path = "/account") {
  const to = await emailOf(uid);
  if (to) await enqueue(to, subject, lines, { link: { label: "Open my account", url: `${appUrl()}${path}` } });
}

// ---------- worker ----------
let busy = false;
export async function runMailWorker(): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    const now = new Date();
    const since = new Date(now.getTime() - 24 * 3600_000).toISOString();
    const { count } = await supabase.from("email_queue").select("id", { count: "exact", head: true }).eq("status", "sent").gte("sent_at", since);
    let sent = count ?? 0;

    const { data: rows } = await supabase
      .from("email_queue")
      .select("id,to_email,subject,body_text,body_html,attempts,priority")
      .eq("status", "queued").lte("run_after", now.toISOString())
      .order("priority").order("id").limit(5);

    for (const r of rows ?? []) {
      // Soft quota: verification mails (priority 0) may use a small reserve above the limit.
      const limit = r.priority === 0 ? config.EMAIL_DAILY_LIMIT + 10 : config.EMAIL_DAILY_LIMIT;
      if (sent >= limit) {
        await supabase.from("email_queue").update({ run_after: new Date(now.getTime() + 3600_000).toISOString(), updated_at: now.toISOString() }).eq("id", r.id).eq("status", "queued");
        continue;
      }
      // Claim the row so two API instances never send the same mail.
      const { data: claimed } = await supabase.from("email_queue").update({ status: "sending", updated_at: now.toISOString() }).eq("id", r.id).eq("status", "queued").select("id");
      if (!claimed?.length) continue;

      const res = await sendMail(r.to_email, r.subject, r.body_text, r.body_html ?? undefined);
      if (res.ok) {
        sent++;
        await supabase.from("email_queue").update({ status: "sent", sent_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", r.id);
      } else {
        const attempts = r.attempts + 1;
        const backoffMin = Math.min(2 ** attempts, 60);
        await supabase.from("email_queue").update({
          status: attempts >= 5 ? "failed" : "queued", attempts, last_error: res.error ?? "unknown",
          run_after: new Date(Date.now() + backoffMin * 60_000).toISOString(), updated_at: new Date().toISOString(),
        }).eq("id", r.id);
      }
    }
  } catch (e) {
    console.error("mail worker error", (e as Error).message);
  } finally {
    busy = false;
  }
}

// Mails stuck in "sending" (instance died mid-send) go back to the queue.
export async function requeueStale() {
  const cutoff = new Date(Date.now() - 5 * 60_000).toISOString();
  await supabase.from("email_queue").update({ status: "queued" }).eq("status", "sending").lt("updated_at", cutoff);
}
