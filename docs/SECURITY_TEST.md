# Security testing

A real penetration test needs an independent tester; the checks below are what you can do yourself before hiring one. They do not replace it. Do this only on **your own** deployment.

## 1. Dependency audit (5 minutes)
```bash
cd backend  && npm audit --omit=dev
cd ../frontend && npm audit --omit=dev
```
Fix "high" and "critical" with `npm audit fix`. The GitHub workflow in `.github/workflows/ci.yml` also runs checks on every push.

## 2. Header check
Open https://securityheaders.com and https://observatory.mozilla.org with your Vercel URL. Expect a good grade (CSP, HSTS, X-Frame-Options, nosniff are set in `vercel.json` and the API).

## 3. Automated scan with OWASP ZAP (free)
1. Install ZAP: https://www.zaproxy.org/download/
2. `docker run -t ghcr.io/zaproxy/zaproxy:stable zap-baseline.py -t https://YOUR-VERCEL-URL -r zap.html`
3. Repeat for the API URL. Read `zap.html`; fix anything rated Medium or higher.

## 4. Manual access-control checklist
Mark each as pass or fail.
- [ ] A signed-out visitor opening `/dashboard` is sent to staff login.
- [ ] A customer account opening `/dashboard` gets 403.
- [ ] A clerk cannot see applications they have not claimed beyond name/number/status.
- [ ] A clerk cannot open another clerk's claimed application.
- [ ] A supervisor cannot approve an application still in clerk verification.
- [ ] Changing the application number in the URL to someone else's, as an applicant, returns 404/403.
- [ ] Calling `GET /api/apps/<no>` without a token returns 401.
- [ ] Documents are never reachable by a direct Supabase Storage URL (bucket is private).
- [ ] PAN/Aadhaar/account numbers never appear in any staff screen, export or audit log (only "ending NNNN").
- [ ] 6 wrong staff passwords in a row triggers a lockout/429.
- [ ] Staff login without the authenticator code is refused.
- [ ] Uploading a `.exe` renamed `.jpg` is refused.
- [ ] A 20 MB upload is refused.
- [ ] Audit log integrity check passes, and fails if you edit a row in the Supabase table editor (do this on a test copy only).

## 5. Secrets hygiene
- `.env` is in `.gitignore`; run `git log -p | grep -i service_role` and confirm nothing is found.
- The Supabase `service_role` key exists only in Render.
- Rotate any key that was ever pasted into chat, email or a screenshot.

## 6. What needs an outside tester
Business-logic abuse, chained attacks, infrastructure review, and a signed report for compliance. Share `docs/SECURITY.md` and `docs/COMPLIANCE.md` with them and give them a staging deployment, never production.
