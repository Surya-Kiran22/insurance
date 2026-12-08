# Security overview

**Built in**
- Supabase RLS default-deny; the browser never talks to the database. Only the API holds the service-role key.
- Passwords handled by Supabase Auth. Generic login errors, 5-failure lockout, per-IP rate limits, 15-minute idle logout for staff.
- TOTP two-step login for Super Admin and Manager, secrets encrypted.
- PAN, Aadhaar and account numbers encrypted at rest (AES-256-GCM); masked everywhere except the narrow cases in DECISIONS #17.
- Uploads: size cap, magic-byte type check, re-encoded images with metadata removed, private storage, streamed through the API with access checks and an audit entry.
- Role/permission checks on every route; the UI only hides buttons. Optimistic concurrency stops two people changing one application at once.
- Append-only, hash-chained audit log; "verify integrity" on the System health page.
- Strict CSP and security headers (Vercel), CORS allowlist and Helmet-style headers (API), no raw HTML rendering.

**Limits you should know**
- Tokens live in `sessionStorage`: safe only while no script injection exists (hence the CSP). HttpOnly cookies would be stronger.
- Clerk "no copy/print/screenshot" measures are deterrents. Someone can photograph a screen. Real protection = limited access + watermark + audit + HR/legal consequences.
- Rate limits are per instance.
- No automated penetration test has been run. Before collecting real KYC data, get one.
- Rotate keys if ever exposed. Never commit `.env`.
