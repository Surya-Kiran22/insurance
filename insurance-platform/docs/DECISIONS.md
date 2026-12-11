# Decisions (Phase 3)

Where the spec was ambiguous, this is what was built. Change any of these by editing the named file.

| # | Decision | Why | Where |
|---|---|---|---|
| 1 | A Manager created by a Super Admin is **active immediately** (approved_by = creator). | A Super Admin is the top of the tree; a second approval would deadlock when only one exists. Say so if you want a second Super Admin to approve managers. | `routes/staff.ts` (`autoApproved`) |
| 2 | Supervisors are approved by **any one Super Admin**. | Matches the spec. | `rights()` in `routes/staff.ts` |
| 3 | Clerks are approved by their **reporting manager** (a Super Admin may also approve). | Matches the spec; Super Admin override avoids stuck accounts. | `rights()` |
| 4 | Unapproved staff can sign in but see **only** a "Pending approval" screen; the API rejects everything except `/api/auth/me`. | Spec: no options visible until approved. | `requireActive`, `RequireStaff.tsx` |
| 5 | **MFA (TOTP) is required for Super Admin and Manager**, optional/not offered for Supervisor and Clerk. | Spec section 12. | `MFA_ROLES` in `routes/auth.ts` |
| 6 | Login is **5 failures / 15 minutes per email**, then locked for the remainder of the window; failures for unknown emails count too. | Stops brute force without leaking which emails exist. Also 20 requests/min/IP. | `routes/auth.ts` |
| 7 | New staff get a **temporary password** set by their creator and must change it at first login. | Creators never keep a usable password. | `must_change_password` |
| 8 | Managers/Supervisors can only see and manage **their own tree**; unknown ids and "not yours" return the same 403. | Spec: rights only for own reports; avoids id probing. | `rights()` |
| 9 | Nobody can grant a right they do not hold; **only a Super Admin can set an expiry** on rights. | Spec: temporary rights come from Super Admin. | `PUT /:id/permissions` |
| 10 | Tokens are kept in `sessionStorage` with a 15-minute idle logout. | Simple and cleared on tab close. Safe only while the app has no XSS, hence the CSP and no `dangerouslySetInnerHTML`. Move to HttpOnly cookies later if preferred. | `lib/auth.tsx` |
| 11 | Password rule stays 8-11 characters as specified; one constant in `config.ts` (and `ChangePassword.tsx`). A longer maximum (for example 64) is safer. | Spec. | `PASSWORD_MAX` |
| 12 | Block takes effect within 30 seconds on a running session (auth cache TTL), immediately on next login. | Avoids a database hit on every request. Lower `TTL` in `auth.ts` for stricter behaviour. | `auth.ts` |
| 13 | Temporary rights are not auto-deleted yet; expired rows are simply ignored. A cleanup job comes with the job queue phase. | Behaviour is already correct. | `loadUser` |

## Not in Phase 3
Per-application rights (day/month/year/application scoping), the audit viewer and exports, clerk verification, and email notifications to new staff.

# Decisions (Phases 4-9)

| # | Decision | Why | Where |
|---|---|---|---|
| 14 | Documents are **streamed through the API** with a canvas watermark carrying the viewer's name, email, IP and time, never given out as storage links. Each view is logged; 200 views/hour cap. | A link can be shared; a watermarked, logged stream is traceable. A browser cannot stop screenshots, so this deters and traces. | `routes/apps.ts`, `ProtectedDoc.tsx` |
| 15 | Agents upload documents **before** their account exists, using a browser-made draft id (UUID) as a capability. Unsubmitted drafts are deleted after 48 h. | Lets the single long form upload KYC as you go without creating accounts for abandoned forms. | `routes/uploads.ts`, `jobs.ts` |
| 16 | Applicants must **verify their email** (signed 48 h link) before they can sign in. | Stops fake sign-ups and typo emails. | `routes/auth.ts` |
| 17 | PAN, Aadhaar and account numbers are **encrypted** (AES-256-GCM, `DATA_ENC_KEY`) with only the last 4 kept readable. Only a Super Admin, or a clerk while verifying, sees them in full. | Limits damage from a database leak. Losing the key makes them unrecoverable. | `crypto.ts`, `rules.ts` |
| 18 | Blur check uses **Laplacian variance**: browser (lenient) then server (authoritative). Thresholds in `BLUR_MIN`. | Cheap and works offline. Tune thresholds with real phone photos. | `rules.ts`, `lib/image.ts` |
| 19 | Dates use the browser's **native date input** (shown in the device's locale), stored as ISO. The audit page shows IST. | Reliable on mobile; avoids a custom picker bug surface. DD-MMM-YYYY display can be added later. | forms |
| 20 | Supervisors and managers see **full details only for applications at their stage**; others show number, name and status. Approved/rejected/blocked are restricted to Super Admin or a per-application "view" grant. | Matches the post-approval visibility rule. | `canSeeFull` in `rules.ts` |
| 21 | Grants: "view" is always for one application; "approve" may be one application (30 days) or a day / month / year in IST. | Spec: scoped, temporary rights from Super Admin. | `routes/grants.ts` |
| 22 | Rate limits are **per server instance** (in memory). With several instances the effective limit multiplies. | No Redis on the free tier. Move to a shared store if you scale out. | `index.ts` |
| 23 | Emails go through a **database queue** with a soft daily cap (default 290) to stay inside Brevo free (300/day). Verification mail has priority. | Prevents silently dropped mail and a blocked account. | `email.ts`, `jobs.ts` |
| 24 | Clerk deterrents (no right-click, copy, print, shortcuts; blur on focus loss/DevTools) are **deterrents only**; real controls are access rules, masking, watermark and audit. | Honesty: browsers cannot enforce this. | `useClerkGuard.ts` |
| 25 | Edit tickets: manager chooses editable fields; supervisor sees only those fields' current values; changes are held until the applicant accepts. Rejection (with reason) notifies both supervisor and manager. Old values are always kept. | Matches the spec. | `routes/tickets.ts`, `routes/me.ts` |
| 26 | Email goes through **Brevo's HTTPS API** (`BREVO_API_KEY`); SMTP is only a fallback. | Render's free plan blocks outbound SMTP ports 25/465/587, so SMTP would never send there. | `mailer.ts` |
| 27 | Audit hash chain takes its id **after** the write lock and hashes the timestamp as epoch seconds. | Concurrent writes can no longer produce a false "tampered" report; no timezone dependence. | `001_init.sql`, `003_workflow.sql` |
| 28 | A clerk can flag **every** agent field, including bank details, associations and PAN/Aadhaar/account numbers. The three numbers are **applicant-only**: staff can flag them and open them for correction, but only the applicant types the new value (stored encrypted; the change log keeps just "ending NNNN"). They are never part of edit tickets. | Keeps full numbers away from staff while still allowing corrections. | `rules.ts`, `sensitive.ts`, `routes/me.ts` |
| 29 | Dates are shown as DD-MMM-YYYY (for example 15-Aug-1990) in read-only views; input boxes use the browser's native date picker. | Native pickers are reliable on phones. | `lib/fields.ts` |
| 30 | The clerk DevTools check only **reports**; it no longer blurs the page. | The window-size heuristic gave false alarms. | `useClerkGuard.ts` |
| 31 | **PAN, Aadhaar and the bank block are optional** for agents (per the latest instruction). PAN/Aadhaar number and photo may each be left empty. Bank details are all-or-nothing: if an account number is given, the account type, IFSC and bank proof are required. Bank and branch are typed or auto-filled from the IFSC. **Reverse IFSC** (pick bank and branch to find the IFSC) is not built: no free lookup service offers it, so IFSC is optional and typeable instead. | Collecting less sensitive data also lowers legal risk. A clerk can still flag any of these later. | `validators.ts`, `routes/register.ts`, `004_optional_kyc_bank.sql` |
| 32 | Companies and achievements are multi-select dropdowns; dates typed or picked as DD-MMM-YYYY and times as hh:mm AM/PM (stored as ISO and 24-hour) | Matches the flow PDF; the browser's own pickers vary by locale |
| 33 | Corrections monitor (`GET /api/apps/monitor`, `/dashboard/monitor`) for supervisors, managers and super admins | Shows waiting-for-applicant, applicant-rejected changes and recently resubmitted; number, name and status only |
| 34 | Clerk flags show a pop-up on arrival, a corner pill that stays until all are fixed, and a callout beside each item | Spec: pop-up continues until the user rectifies |
