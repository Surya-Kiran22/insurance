import type { NextFunction, Request, Response } from "express";
import { randomUUID } from "node:crypto";

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export const asyncH =
  (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  const ref = randomUUID().slice(0, 8);
  if (err instanceof ApiError) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message, ref } });
  }
  // Errors raised by body parsers (too large, malformed JSON) carry a 4xx status.
  const status = (err as { status?: number; statusCode?: number })?.status ?? (err as { statusCode?: number })?.statusCode;
  if (typeof status === "number" && status >= 400 && status < 500) {
    return res.status(status).json({
      error: { code: status === 413 ? "ERR_REQUEST_413" : "ERR_REQUEST_400", ref, message: status === 413 ? "That file or request is too large." : "The request could not be read." },
    });
  }
  console.error(`[${ref}]`, req.method, req.path, err); // full detail stays in the server log, keyed by ref
  res.status(500).json({ error: { code: "ERR_SERVER_001", message: "Something went wrong. Please try again.", ref } });
}

// Fetch with a hard timeout so a slow provider cannot hang a request.
export async function fetchJson(url: string, ms = 6000): Promise<any> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    if (!r.ok) throw new ApiError(502, "ERR_PROVIDER_001", "Lookup service unavailable");
    return await r.json();
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(502, "ERR_PROVIDER_002", "Lookup service timed out");
  } finally {
    clearTimeout(t);
  }
}
