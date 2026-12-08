export const API_URL: string = import.meta.env.VITE_API_URL ?? "http://localhost:8080";

export class ApiFailure extends Error {
  constructor(public code: string, message: string, public ref?: string, public status = 0, public retryAfter = 0) {
    super(message);
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function failure(res: Response): Promise<ApiFailure> {
  const body = await res.json().catch(() => ({}));
  const e = body?.error ?? {};
  const retry = Number(res.headers.get("Retry-After") ?? 0);
  const fallback = res.status === 429 ? "Too many attempts. Please wait a moment and try again." : res.status === 503 ? "The service is busy. Please try again shortly." : "Request failed";
  return new ApiFailure(e.code ?? "ERR_UNKNOWN", e.message ?? fallback, e.ref, res.status, retry);
}

// JSON request. Retries once on a network failure or 503 (this covers a sleeping free-tier server waking up).
export async function api<T>(path: string, init: RequestInit = {}, retries = 1): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30_000);
  try {
    const res = await fetch(`${API_URL}${path}`, {
      ...init, signal: ctrl.signal,
      headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
    });
    if (res.status === 503 && retries > 0) { await wait(3000); return api<T>(path, init, retries - 1); }
    if (!res.ok) throw await failure(res);
    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof ApiFailure) throw err;
    if (retries > 0) { await wait(3000); return api<T>(path, init, retries - 1); }
    throw new ApiFailure("ERR_NETWORK", "Cannot reach the server. Check your connection and try again.");
  } finally {
    clearTimeout(timer);
  }
}

// Binary download (protected documents, exports).
export async function apiBlob(path: string, headers: Record<string, string> = {}): Promise<Blob> {
  try {
    const res = await fetch(`${API_URL}${path}`, { headers });
    if (!res.ok) throw await failure(res);
    return await res.blob();
  } catch (err) {
    if (err instanceof ApiFailure) throw err;
    throw new ApiFailure("ERR_NETWORK", "Cannot reach the server. Check your connection and try again.");
  }
}

// Raw file upload (image/jpeg, image/png or application/pdf), metadata in headers.
export async function apiUpload<T>(path: string, blob: Blob, headers: Record<string, string>): Promise<T> {
  try {
    const res = await fetch(`${API_URL}${path}`, { method: "POST", body: blob, headers: { "Content-Type": blob.type, ...headers } });
    if (!res.ok) throw await failure(res);
    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof ApiFailure) throw err;
    throw new ApiFailure("ERR_NETWORK", "Upload failed. Check your connection and try again.");
  }
}

export const errText = (e: unknown) => {
  const f = e as ApiFailure;
  return f?.ref ? `${f.message} (ref ${f.ref})` : f?.message || "Something went wrong";
};

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
