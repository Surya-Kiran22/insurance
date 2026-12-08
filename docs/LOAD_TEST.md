# Load test (500 concurrent users)

Never run this against production with real people on it, and never against a service you do not own.

## Prepare
1. A **staging copy**: second Render service and second Supabase project with the same migrations (or temporarily test your real one before launch, with no customers).
2. A test user: register and verify a customer account, e.g. `loadtest@example.com`.
3. Install k6: https://k6.io/docs/get-started/installation/

## Run
```bash
k6 run -e API=https://YOUR-STAGING-API.onrender.com \
       -e EMAIL=loadtest@example.com -e PASSWORD='Str0ng#Pass1' \
       loadtest/login.js
```
It ramps 0 -> 100 -> 500 virtual users over 5 minutes, then ramps down. Each user calls `/health`, `/api/public/content`, then tries to log in.

## Read the result
| Metric | Pass |
|---|---|
| `http_req_failed` | under 2 percent |
| `http_req_duration p(95)` | under 1500 ms |
| `health 200`, `content 200` checks | about 100 percent |

## Important caveats
- **Login is limited per IP.** All virtual users share your IP, so most logins return 429. That counts as a pass ("login ok or limited") and shows the protection works. To measure real login capacity, run from several machines or raise the limit on staging only.
- **Free tier will not pass 500 sustained users**: one small instance (0.1 CPU). Expect slow answers or 503 from the overload guard (`MAX_INFLIGHT=150`) instead of a crash; that is by design. For 500 real concurrent logins use a paid Render plan with 2+ instances (uncomment `scaling` in `render.yaml`) and a paid Supabase plan.
- Supabase Auth has its own rate limits; watch its dashboard during the test.
- Watch Render > Metrics (CPU, memory) while the test runs. Memory growing without stopping means a leak: send me the graph.

## What "never crash" means here
The server answers 503 when overloaded, restarts on a crash (Render does this automatically), and has a health check. It cannot promise zero downtime on the free plan.
