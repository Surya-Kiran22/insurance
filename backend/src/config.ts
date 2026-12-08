import "dotenv/config";
import { z } from "zod";

const hex64 = z.string().regex(/^[0-9a-fA-F]{64}$/, "must be 64 hex characters (openssl rand -hex 32)");

const schema = z.object({
  NODE_ENV: z.string().default("development"),
  PORT: z.coerce.number().default(8080),
  FRONTEND_ORIGIN: z.string().min(1),
  SUPABASE_URL: z.string().url(),
  SUPABASE_ANON_KEY: z.string().min(10),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(10),
  MFA_ENC_KEY: hex64, // encrypts staff TOTP secrets
  DATA_ENC_KEY: hex64, // encrypts PAN / Aadhaar / bank account numbers (use a DIFFERENT value)
  TICKET_SECRET: z.string().min(32),
  // Render's free plan blocks SMTP ports 25/465/587. Brevo's HTTPS API (port 443) works everywhere, so it is preferred when set.
  BREVO_API_KEY: z.string().optional(),
  BREVO_SMTP_PORT: z.coerce.number().default(587), // use 2525 if 587 is blocked on your host
  BREVO_SMTP_USER: z.string().optional(),
  BREVO_SMTP_KEY: z.string().optional(),
  MAIL_FROM: z.string().default("no-reply@example.com"),
  EMAIL_DAILY_LIMIT: z.coerce.number().default(290), // Brevo free plan is about 300/day
  MAX_INFLIGHT: z.coerce.number().default(150), // above this the API answers 503 instead of falling over
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}
export const config = parsed.data;

// Single place to change the password rule (spec says 8-11; a longer max is safer).
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 11;
