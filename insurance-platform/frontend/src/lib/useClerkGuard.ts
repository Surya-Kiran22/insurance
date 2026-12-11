import { useEffect, useRef, useState } from "react";

// Deterrents for clerk screens: no right-click, copy, drag, print, save or DevTools shortcuts; content blurs when
// the tab is hidden; an open DevTools panel is only reported (the size heuristic is unreliable, so it never blocks work); each event is reported to the audit log.
// These only discourage. The real controls are the access rules, masked data and the audit trail.
export function useClerkGuard(enabled: boolean, appNo: string | null, report: (type: string, appNo: string | null) => void) {
  const [blurred, setBlurred] = useState(false);
  const last = useRef<Record<string, number>>({});

  useEffect(() => {
    if (!enabled) return;
    document.body.classList.add("guard");
    const send = (t: string) => {
      const now = Date.now();
      if (now - (last.current[t] ?? 0) < 10_000) return; // at most one report per type per 10 s
      last.current[t] = now;
      report(t, appNo);
    };
    const stop = (type: string) => (e: Event) => { e.preventDefault(); send(type); };
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      if (k === "f12" || (mod && ["s", "p", "c", "u", "a", "x"].includes(k)) || (mod && e.shiftKey && ["i", "j", "c"].includes(k)) || k === "printscreen") {
        e.preventDefault(); send("shortcut");
      }
    };
    const onVis = () => { if (document.hidden) { setBlurred(true); send("tab_hidden"); } else setBlurred(false); };
    const onPrint = () => send("print");
    let devOpen = false;
    const timer = setInterval(() => {
      const open = window.outerWidth - window.innerWidth > 160 || window.outerHeight - window.innerHeight > 200;
      if (open && !devOpen) send("devtools");
      devOpen = open;
    }, 1500);

    const ev: Array<[string, EventListener]> = [
      ["contextmenu", stop("copy")], ["copy", stop("copy")], ["cut", stop("copy")], ["dragstart", stop("copy")], ["selectstart", (e) => e.preventDefault()],
      ["keydown", onKey as EventListener], ["visibilitychange", onVis], ["beforeprint", onPrint],
    ];
    const target = (n: string): EventTarget => (n === "beforeprint" ? window : document);
    ev.forEach(([n, f]) => target(n).addEventListener(n, f));
    return () => {
      document.body.classList.remove("guard");
      clearInterval(timer);
      ev.forEach(([n, f]) => target(n).removeEventListener(n, f));
    };
  }, [enabled, appNo, report]);

  return { blurred };
}
