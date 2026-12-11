# Deploy, step by step (about 45 minutes)

Do these in order. Keep a private note of every key you generate.

## 1. Supabase (database)
1. supabase.com > New project (pick the Mumbai region). Save the database password.
2. **SQL editor**: run `supabase/migrations/001_init.sql`, then `002_staff_auth.sql`, then `003_workflow.sql`, then `004_optional_kyc_bank.sql`. Run each as its own query; all must finish without errors.
3. **Authentication > Providers > Email**: keep "Confirm email" **ON**. (The API relies on this so unverified people cannot sign in.) Turn **off** public sign-ups if the option exists: accounts are created only by the API.
4. **Project settings > API**: copy the URL, the `anon` key and the `service_role` key. The service_role key is a master key. It goes only into Render, never into the frontend.
5. **Storage**: migration 003 creates a private bucket `registration-docs`. Confirm it exists and is **not public**.

## 2. Brevo (email)
1. Create an account, then **SMTP & API > API keys**: generate an API key and put it in Render as `BREVO_API_KEY`. **Why API and not SMTP:** Render's free plan blocks outbound SMTP ports (25, 465, 587), so SMTP would silently fail there ([Render notice](https://render.com/changelog/free-web-services-will-no-longer-allow-outbound-traffic-to-smtp-ports)). The API uses HTTPS and works. (SMTP login/key still work on paid hosts or locally.)
2. **Senders & domains**: add and verify the address or domain you will send from. For good inbox delivery add the SPF/DKIM records Brevo shows (needs a domain).
3. Free plan is about 300 emails/day. The app stops at 290.

## 3. Generate secrets
Run three times and keep the three different values: `openssl rand -hex 32`
Use them for `MFA_ENC_KEY`, `DATA_ENC_KEY`, `TICKET_SECRET`. **Back up `DATA_ENC_KEY`**: if it is lost, stored PAN/Aadhaar/account numbers cannot be read again.

## 4. Render (backend)
1. Push this folder to a GitHub repo. Render > New > Blueprint > pick the repo (it reads `render.yaml`).
2. Fill every variable marked secret (list in `backend/.env.example`). `FRONTEND_ORIGIN` = your Vercel URL (you can set it after step 5 and redeploy).
3. After deploy, open `https://YOUR-API.onrender.com/health`. It should answer `{"ok":true}`.
4. **Create the first Super Admin** (Render > Shell, or locally with the same env):
   `SEED_EMAIL=you@example.com SEED_PASSWORD='Str0ng#Pass' SEED_NAME='Director' npm run seed:admin`
   Then sign in at `/staff-login`; you will be asked to set up an authenticator app (Google Authenticator, Authy, etc.).

## 5. Vercel (frontend)
1. New project > import the repo > **Root directory: `frontend`**.
2. Environment variables: `VITE_API_URL` (Render URL, no trailing slash), `VITE_COMPANY_NAME`, `VITE_SUPPORT_EMAIL`, `VITE_SUPPORT_PHONE`.
3. Deploy. Copy the Vercel URL into Render's `FRONTEND_ORIGIN` and redeploy Render.
4. If you use a custom domain, add it to `FRONTEND_ORIGIN` too (comma separated, the first is used in email links).

## 6. Keep the free server awake
Render free sleeps after ~15 minutes idle (the first visit then takes up to a minute; the site shows a "waking up" notice). Create a free monitor at uptimerobot.com that requests `https://YOUR-API.onrender.com/health` every 5 minutes. This also alerts you if the site is down.

## 7. Smoke test (do all of it before telling anyone)
1. Register a customer with a real inbox. Receive the verification email, click it, sign in at `/login`.
2. Register an agent with real photos, including a deliberately blurry one (must be refused).
3. In `/staff-login` as Super Admin: create a Manager, then (as Manager) a Supervisor, (as Super Admin) approve the Supervisor, create and approve a Clerk.
4. As the clerk: open the application, claim it, flag a field, return it. As the applicant: correct it and resubmit. As the clerk: verify. Then supervisor and manager approve.
5. Check the audit log, run an export in each format, and use "Verify audit log integrity" on the System health page.
6. Create an offer and a video as a Manager, enable them, approve as Super Admin, and see them on the home page.

## Optional: Cloudflare (recommended)
Put your domain behind Cloudflare (free) for DDoS protection and caching of the frontend. Keep the API proxied but do not cache `/api/*`.
