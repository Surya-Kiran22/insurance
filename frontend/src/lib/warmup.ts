import { API_URL } from "./api";

// Wake the (free-tier) server the moment the site opens, before React has even drawn the page,
// then keep it awake while a tab is open and visible, so buttons answer at once instead of after a 30-60 second cold start.
const ping = () => { fetch(`${API_URL}/health`, { cache: "no-store", keepalive: true }).catch(() => undefined); };

export function startWarmup() {
  try {
    const link = document.createElement("link");
    link.rel = "preconnect"; link.href = API_URL; link.crossOrigin = "anonymous";
    document.head.appendChild(link);
  } catch { /* not essential */ }
  ping();
  setInterval(() => { if (!document.hidden) ping(); }, 4 * 60_000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) ping(); });
}
