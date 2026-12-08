# Hosting limits and the "500 users, never crash" goal

Be clear about what free hosting can and cannot promise.

| Part | Free tier reality | What the code does about it |
|---|---|---|
| Render API | One instance, sleeps when idle, limited CPU/RAM. No load balancer on free. | Back-pressure (`MAX_INFLIGHT`, answers 503 + Retry-After instead of falling over), request timeouts, graceful shutdown, caching of auth lookups, queued email, keep-warm pinger, "waking up" notice. |
| Vercel | Static frontend on a global CDN: handles 500+ visitors easily. Hobby plan is **non-commercial only**; a business needs Pro. | Code-split pages, long-cache assets. |
| Supabase | Free projects pause after a week of inactivity and have connection limits. | All queries go through the API; keep a pinger running. |
| Brevo | ~300 emails/day. | Queue with a 290/day soft cap. |

**Honest summary:** the free stack comfortably serves 500 people browsing and logging in over time. 500 *truly simultaneous* logins on one free instance will be slowed by rate limits and back-pressure, but should degrade (slower, "try again") rather than crash. For a hard guarantee: Render Starter or higher with 2+ instances (uncomment `scaling` in `render.yaml`), Supabase Pro, a Brevo paid plan, and move rate limiting to a shared store (rate limits are per instance today).

Test it yourself with `loadtest/login.js` (k6) against a staging copy.
