# Render + Vercel + Supabase: host, build, run and test

This is the single guide to follow. Every value below matches `render.yaml`, `backend/package.json` and `frontend/package.json`.

> **Honest status.** The code was type-checked and its business-rule tests pass (13/13), but it has not yet been installed, built and run end to end on a machine with internet access. Your first `npm install && npm run build` (Part B) is therefore the real test. If a build fails, copy the first red error message; each one is a small fix.

## Part A. What you need (accounts, all free tier)
| Account | Used for | Needs from you |
|---|---|---|
| GitHub | holds the code, Render and Vercel deploy from it | create a private repo |
| Supabase | database, auth, private file storage | create a project |
| Render | backend API | connect GitHub |
| Vercel | frontend website | connect GitHub |
| Brevo | email | API key + a verified sender address |
| UptimeRobot (optional) | stops the free server sleeping | one monitor |

Software on your computer: Node.js 20 or 22, Git, and (for load tests) k6.

## Part B. Run it on your computer first (15 minutes)
```bash
# 1. Backend
cd backend
cp .env.example .env          # fill in the values (see Part D)
npm install
npm run typecheck             # must print nothing
npm test                      # must say pass 13, fail 0
npm run build                 # creates dist/
npm run dev                   # API on http://localhost:8080  -> open /health

# 2. Frontend (new terminal)
cd frontend
cp .env.example .env          # VITE_API_URL=http://localhost:8080
npm install
npm run build                 # runs the type-check and the production build
npm run dev                   # site on http://localhost:5173
```
Database first: do Part C step 1 before starting the backend, or the API cannot talk to Supabase.

## Part C. Deploy, in this order

### 1. Supabase
1. New project (region Mumbai). Save the database password.
2. SQL editor: run `supabase/migrations/001_init.sql`, `002_staff_auth.sql`, `003_workflow.sql`, `004_optional_kyc_bank.sql`, **one at a time, in that order**. Each must say "Success".
3. Authentication > Providers > Email: **Confirm email = ON**. Turn public sign-ups off if offered.
4. Project settings > API: copy `URL`, `anon` key, `service_role` key. The service_role key goes **only** into Render.
5. Storage: bucket `registration-docs` must exist and be **private**.

### 2. Brevo
1. SMTP & API > API keys > create key -> `BREVO_API_KEY`.
2. Senders & domains: verify the address in `MAIL_FROM`. Unverified senders are rejected.
3. Why the API and not SMTP: Render's free plan blocks SMTP ports, so SMTP mail would never leave.

### 3. Secrets
Run `openssl rand -hex 32` three times for `MFA_ENC_KEY`, `DATA_ENC_KEY`, `TICKET_SECRET`. Back up `DATA_ENC_KEY` safely; losing it makes stored PAN/Aadhaar/account numbers unreadable.

### 4. Render (backend)
1. Push the project to GitHub (the repo root is the folder that contains `render.yaml`, `backend/`, `frontend/`, `supabase/`).
2. Render dashboard > New > **Blueprint** > pick the repo. It reads `render.yaml`:
   - Root directory `backend`
   - Build command `npm install --include=dev && npm run build` (the `--include=dev` is needed because Render sets `NODE_ENV=production`, which would otherwise skip TypeScript)
   - Start command `npm start`
   - Health check path `/health`
3. Fill the secret variables Render asks for: see Part D.
4. Wait for "Live". Open `https://YOUR-API.onrender.com/health`. Expect `{"ok":true}`.
5. Create the first Super Admin. Render > your service > **Shell** (paid plans) or run it on your computer with the same `.env`:
   ```bash
   cd backend
   SEED_EMAIL=you@example.com SEED_PASSWORD='Str0ng#Pass1' SEED_NAME='Director' npm run seed:admin
   ```
   (`tsx` is a dev dependency; on your computer `npm install` has already installed it. The free Render plan has no Shell, so use your computer.)
6. Sign in at `/staff-login`. You will be asked to set up an authenticator app.

### 5. Vercel (frontend)
1. New Project > import the repo > **Root Directory: `frontend`**. Framework preset: Vite.
2. Build command `npm run build`, output directory `dist` (the defaults).
3. Environment variables (Production):
   `VITE_API_URL` = your Render URL, no trailing slash
   `VITE_COMPANY_NAME`, `VITE_SUPPORT_EMAIL`, `VITE_SUPPORT_PHONE`
4. Deploy. `vercel.json` already contains the page rewrites and the security headers.
5. Copy the Vercel URL into Render `FRONTEND_ORIGIN`, then **Manual Deploy > Deploy latest commit** on Render. A wrong or missing `FRONTEND_ORIGIN` is the cause of almost every "CORS" or "Failed to fetch" error.

### 6. Keep the free server awake
UptimeRobot > New monitor > HTTP(s) > `https://YOUR-API.onrender.com/health` every 5 minutes.

## Part D. Environment variables
**Render (backend)**
| Name | Value |
|---|---|
| `NODE_ENV` | `production` (set by render.yaml) |
| `NODE_VERSION` | `22` (set by render.yaml) |
| `FRONTEND_ORIGIN` | your Vercel URL(s), comma separated; first one is used in email links |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | from Supabase > Settings > API |
| `MFA_ENC_KEY`, `DATA_ENC_KEY`, `TICKET_SECRET` | three different `openssl rand -hex 32` values |
| `BREVO_API_KEY` | Brevo API key |
| `MAIL_FROM` | `"Your Company <no-reply@yourdomain.com>"` (verified in Brevo) |
| `BREVO_SMTP_USER`, `BREVO_SMTP_KEY` | optional, only for SMTP on paid hosts |
| `EMAIL_DAILY_LIMIT` | `290` |
| `MAX_INFLIGHT` | `150` |

**Vercel (frontend)**: `VITE_API_URL`, `VITE_COMPANY_NAME`, `VITE_SUPPORT_EMAIL`, `VITE_SUPPORT_PHONE`.

## Part E. Smoke test (do all of it before you tell anyone)
1. `/health` returns `{"ok":true}`.
2. Open the Vercel site. Home, Customers, Agents, Our team pages load; the 3D hero animates; **Admin Login** is in the footer of every page.
3. Register a customer with a real inbox, click the email link, sign in at `/login`.
4. Register an agent with PAN, Aadhaar and bank details **left empty**: it must be accepted. Register another with an account number but no IFSC: it must be refused with a clear message.
5. Upload a deliberately blurry photo: must be refused.
6. Staff flow: Super Admin creates Manager > Manager creates Supervisor > Super Admin approves > create and approve a Clerk.
7. Clerk claims an application, flags a field, returns it. Applicant corrects and resubmits. Clerk verifies; Supervisor and Manager approve.
8. Audit log: filter by day/month/year; export Word, Excel, PDF. System health > "Verify audit log integrity" must pass.
9. Visit `/does-not-exist` (404 page) and stop the API briefly (offline/waking banner shows).

## Part F. Troubleshooting
| Symptom | Cause and fix |
|---|---|
| Render build: `tsc: not found` | Build command lost `--include=dev`. Restore the one in `render.yaml`. |
| Render build: TypeScript error | Open the build log, read the first error, fix that file. `npm run typecheck` in `backend/` reproduces it locally. |
| Render: "Port scan timeout" | App must listen on `process.env.PORT`; do not set `PORT` manually. |
| Browser: CORS / "Failed to fetch" | `FRONTEND_ORIGIN` on Render does not exactly match the Vercel URL (no trailing slash, https). Fix and redeploy Render. |
| First request takes about a minute | Free instance was asleep. Add the UptimeRobot monitor. |
| No emails arrive | `BREVO_API_KEY` missing, sender not verified in Brevo, or the 290/day cap was reached. Check Render logs for `mail`. |
| Cannot sign in after registering | Email not verified yet; "Confirm email" must be ON and the link clicked. |
| Staff login asks for MFA and fails | Phone clock is wrong. Set it to automatic time. |
| `seed:admin` fails | Run migrations first; password needs 12+ chars with upper, lower, digit, symbol. |
| Vercel build fails at `tsc` | Same as Render: first error in the log. |
| 429 Too Many Requests | The rate limiter working. Wait a minute. |
| Pictures refused as "blurry" | Retake in daylight and hold still. |

## Part G. Limits you should know
- Render free = one instance, so no true load balancing. Autoscaling needs a paid plan (uncomment the `scaling` block in `render.yaml`). The app is stateless apart from per-instance rate limits.
- Brevo free is about 300 emails/day.
- Supabase free pauses after a week of inactivity and has storage limits.
