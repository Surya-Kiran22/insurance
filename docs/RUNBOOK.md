# Runbook

| Situation | What to do |
|---|---|
| Site says "waking up" | Free server was asleep. Normal. Set up the UptimeRobot pinger. |
| Many 503 "busy" | Load is above capacity. Raise Render plan/instances; check System health. |
| Emails not arriving | System health > Email. Check Brevo key and verified sender, the daily cap, and the spam folder. Failed rows can be retried by setting their status back to `queued` in Supabase. |
| Need to pause sign-ups | System health > Turn maintenance on (staff can still work). |
| Staff locked out | Wait out the 15-minute lock, or a Super Admin resets via Staff. Lost authenticator: a Super Admin must clear that user's MFA in the database (`mfa_secret_enc = null, mfa_pending_enc = null, mfa_enabled = false on that profile`). |
| Suspected data leak | Block affected staff, rotate `SUPABASE_SERVICE_ROLE_KEY` and `TICKET_SECRET`, review the audit log by day, run the integrity check, follow your breach process. Do not rotate `DATA_ENC_KEY` without re-encrypting. |
| Supabase paused | Open the project and press Restore. Keep the pinger running. |
| Deploy broke something | Render and Vercel: redeploy the previous successful deploy from their dashboards. |
