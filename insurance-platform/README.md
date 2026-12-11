# Insurance Agent & Customer Platform

> **Start here: [docs/RENDER_GUIDE.md](docs/RENDER_GUIDE.md)** (host, build, run, test). Also: [LOAD_TEST](docs/LOAD_TEST.md), [SECURITY_TEST](docs/SECURITY_TEST.md).

React + Vite + TypeScript (Vercel) · Express + TypeScript (Render) · Supabase (Postgres, Auth, private Storage) · Brevo email (HTTPS API; SMTP fallback)

## What is in it
- Public site with an **Admin Login** button in the footer of every page, error pages (403/404/500, error boundary, maintenance), "server waking up" and offline notices
- **Customer** and **Agent** registration (Aadhaar/PAN number and/or photo, blur rejection, selfie, signature, bank details with IFSC autofill, associations/companies/achievements, bio/experience typed or uploaded), draft autosave, pincode autofill, live email check, email verification
- **Staff hierarchy**: Super Admin > Manager > Supervisor > Clerk, with creation/approval rules, rights matrix, MFA for Super Admin and Manager
- **Workflow**: clerk claim/verify with per-field and per-document flags, return to applicant, applicant corrections; 1st-level (supervisor) and 2nd-level (manager) approval; reject with reason; hold/KYC/block/restore
- **Edit tickets** after first-level approval with field-level permission, applicant accept/reject (reason required), old values kept
- **Visibility rules**: approved applications show only number, name and status unless Super Admin or a time-limited per-application right
- Offers box (right) and YouTube box (bottom) with enable/disable, Super Admin approval, no delete once enabled
- **Audit log** (hash-chained, tamper check) with Day / Month / Year / Range filters and Excel / Word / PDF export; registration export
- Email queue, system health page, maintenance mode, privacy requests (export/deletion)

## Run locally
1. Supabase: run `supabase/migrations/001_init.sql`, `002_staff_auth.sql`, `003_workflow.sql`, `004_optional_kyc_bank.sql` in order.
2. Backend:
   ```
   cd backend && cp .env.example .env     # fill it in (see docs/DEPLOY.md for keys)
   npm install && npm run dev             # http://localhost:8080/health
   SEED_EMAIL=you@example.com SEED_PASSWORD='Str0ng#Pass' SEED_NAME='Director' npm run seed:admin
   npm test                               # business-rule tests
   ```
3. Frontend:
   ```
   cd frontend && cp .env.example .env && npm install && npm run dev   # http://localhost:5173
   ```

## Deploy
Follow **docs/DEPLOY.md** (Supabase, Brevo, Render, Vercel, uptime pinger, smoke test).

## Read these before going live
- `docs/HOSTING.md`: what free hosting can and cannot do for "500 users, never crash"
- `docs/SECURITY.md`: protections and their limits
- `docs/COMPLIANCE.md`: DPDP / Aadhaar / IRDAI questions for a lawyer
- `docs/DECISIONS.md`: every judgement call where the spec was open
- `docs/RUNBOOK.md`: what to do when things go wrong

## Honest status
The code was written and checked for syntax and business-rule logic (`npm test`), but **this package has not yet been installed, built or run end to end** by the author: the build environment had no network. Expect to fix a few type or runtime errors on the first `npm install && npm run build`; CI (`.github/workflows/ci.yml`) will show them. Run the smoke test in docs/DEPLOY.md and a penetration test before handling real KYC data.
