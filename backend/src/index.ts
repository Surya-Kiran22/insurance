import express from "express";
import helmet from "helmet";
import cors from "cors";
import compression from "compression";
import rateLimit from "express-rate-limit";
import type { NextFunction, Request, Response } from "express";
import { config } from "./config.js";
import { supabase } from "./supabase.js";
import { ApiError, errorHandler } from "./http.js";
import { isMaintenance } from "./settings.js";
import { startJobs } from "./jobs.js";
import { lookup } from "./routes/lookup.js";
import { register } from "./routes/register.js";
import { uploads } from "./routes/uploads.js";
import { authRoutes } from "./routes/auth.js";
import { staffRoutes } from "./routes/staff.js";
import { appRoutes } from "./routes/apps.js";
import { ticketRoutes } from "./routes/tickets.js";
import { meRoutes } from "./routes/me.js";
import { grantRoutes } from "./routes/grants.js";
import { auditRoutes } from "./routes/audit.js";
import { contentRoutes, publicRoutes } from "./routes/content.js";
import { adminRoutes } from "./routes/admin.js";

const app = express();
app.set("trust proxy", 1); // Render sits behind a proxy
app.disable("x-powered-by");

app.use(helmet());
app.use(compression());
app.use(cors({
  // Forgiving: ignores spaces, quotes and a trailing slash in FRONTEND_ORIGIN.
  origin: config.FRONTEND_ORIGIN.split(",").map((s) => s.trim().replace(/^["']|["']$/g, "").replace(/\/+$/, "")).filter(Boolean),
  methods: ["GET", "POST", "PUT", "DELETE"],
  allowedHeaders: ["Content-Type", "Authorization", "X-Draft-Id", "X-Doc-Type"],
  maxAge: 600,
}));
app.use(express.json({ limit: "100kb" }));

// Liveness: no dependencies. Used by Render and by uptime pingers. Placed first so it is never blocked.
app.get("/health", (_req, res) => res.json({ ok: true }));

// Back-pressure: past this many requests in flight, answer 503 + Retry-After instead of falling over.
let inflight = 0;
app.use((req: Request, res: Response, next: NextFunction) => {
  if (inflight >= config.MAX_INFLIGHT) {
    return res.status(503).set("Retry-After", "5").json({ error: { code: "ERR_BUSY_001", message: "We are very busy right now. Please try again in a few seconds." } });
  }
  inflight++;
  let done = false;
  const release = () => { if (!done) { done = true; inflight--; } };
  res.on("finish", release);
  res.on("close", release);
  next();
});

app.use((_req, res, next) => {
  res.setTimeout(30_000, () => {
    if (!res.headersSent) res.status(503).set("Retry-After", "5").json({ error: { code: "ERR_TIMEOUT_001", message: "The server is busy. Please retry." } });
  });
  res.set("Cache-Control", "no-store"); // API answers are never cached (public routes override this)
  next();
});

app.use("/api", rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: true, legacyHeaders: false }));

app.get("/ready", async (_req, res) => {
  const { error } = await supabase.from("app_settings").select("key").limit(1);
  res.status(error ? 503 : 200).json({ ok: !error });
});

// Maintenance mode: public sign-ups and applicant logins pause; staff and the status page keep working.
const PAUSED = ["/api/register", "/api/uploads", "/api/auth/user-login", "/api/me"];
app.use(async (req, _res, next) => {
  try {
    if (PAUSED.some((p) => req.path.startsWith(p)) && (await isMaintenance())) {
      return next(new ApiError(503, "ERR_MAINT_001", "The site is under maintenance. Please come back soon."));
    }
    next();
  } catch (e) { next(e); }
});

app.use("/api/public", publicRoutes);
app.use("/api/lookup", lookup);
app.use("/api/register", register);
app.use("/api/uploads", uploads);
app.use("/api/auth", authRoutes);
app.use("/api/me", meRoutes);
app.use("/api/staff", staffRoutes);
app.use("/api/apps", appRoutes);
app.use("/api/tickets", ticketRoutes);
app.use("/api/grants", grantRoutes);
app.use("/api/audit", auditRoutes);
app.use("/api/content", contentRoutes);
app.use("/api/admin", adminRoutes);

app.use((_req, _res, next) => next(new ApiError(404, "ERR_NOTFOUND_001", "Not found")));
app.use(errorHandler);

const server = app.listen(config.PORT, () => console.log(`API listening on :${config.PORT}`));
const stopJobs = startJobs();

function shutdown() {
  stopJobs();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
process.on("unhandledRejection", (e) => console.error("unhandledRejection", e));
process.on("uncaughtException", (e) => {
  console.error("uncaughtException", e);
  shutdown(); // log, finish in-flight requests, exit: the platform restarts us
});
