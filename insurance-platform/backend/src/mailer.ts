import nodemailer from "nodemailer";
import { config } from "./config.js";

// Two ways to send through Brevo:
//  1. HTTPS API (BREVO_API_KEY): works on every host, including Render free where SMTP ports are blocked. Preferred.
//  2. SMTP relay (BREVO_SMTP_USER / BREVO_SMTP_KEY): used when no API key is set.
const transporter =
  config.BREVO_SMTP_USER && config.BREVO_SMTP_KEY
    ? nodemailer.createTransport({
        host: "smtp-relay.brevo.com",
        port: config.BREVO_SMTP_PORT,
        secure: false, // STARTTLS
        auth: { user: config.BREVO_SMTP_USER, pass: config.BREVO_SMTP_KEY },
        connectionTimeout: 10_000,
        socketTimeout: 15_000,
      })
    : null;

// "Name <a@b.com>" or "a@b.com"
function sender(): { name?: string; email: string } {
  const m = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(config.MAIL_FROM);
  return m ? { name: m[1].replace(/^"|"$/g, "") || undefined, email: m[2] } : { email: config.MAIL_FROM.trim() };
}

export async function sendMail(to: string, subject: string, text: string, html?: string): Promise<{ ok: boolean; error?: string }> {
  try {
    if (config.BREVO_API_KEY) {
      const res = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "api-key": config.BREVO_API_KEY, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ sender: sender(), to: [{ email: to }], subject, textContent: text, ...(html ? { htmlContent: html } : {}) }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) return { ok: false, error: `Brevo API ${res.status}: ${(await res.text()).slice(0, 250)}` };
      return { ok: true };
    }
    if (!transporter) return { ok: false, error: "Email is not configured (set BREVO_API_KEY or BREVO_SMTP_USER/KEY)" };
    await transporter.sendMail({ from: config.MAIL_FROM, to, subject, text, html });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err as Error).message.slice(0, 300) };
  }
}
