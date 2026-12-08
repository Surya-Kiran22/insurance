import { useRef } from "react";

// A depth scene built from plain CSS 3D (no extra library, so nothing to install and no bundle cost).
// It sways gently, tilts toward the pointer, and stays still for people who prefer reduced motion.
export default function Hero3D() {
  const stage = useRef<HTMLDivElement>(null);

  function tilt(e: React.PointerEvent<HTMLDivElement>) {
    const el = stage.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty("--tx", String(((e.clientX - r.left) / r.width - 0.5) * 24));
    el.style.setProperty("--ty", String(((e.clientY - r.top) / r.height - 0.5) * -18));
  }
  function reset() {
    stage.current?.style.setProperty("--tx", "0");
    stage.current?.style.setProperty("--ty", "0");
  }

  return (
    <div className="hero3d" ref={stage} onPointerMove={tilt} onPointerLeave={reset} aria-hidden="true">
      <div className="h3-scene">
        <div className="h3-plane h3-grid" />
        <div className="h3-ring h3-ring-a" />
        <div className="h3-ring h3-ring-b" />
        <div className="h3-shield">
          <svg viewBox="0 0 64 64" width="96" height="96" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <path d="M32 6 10 14v16c0 14 9 24 22 28 13-4 22-14 22-28V14L32 6Z" />
            <path d="m22 32 7 7 14-15" />
          </svg>
        </div>
        <div className="h3-card h3-c1"><b>Verified</b><span>Documents checked by our team</span></div>
        <div className="h3-card h3-c2"><b>Private</b><span>Sensitive data stored encrypted</span></div>
        <div className="h3-card h3-c3"><b>Tracked</b><span>See every step of your application</span></div>
        <span className="h3-dot h3-d1" /><span className="h3-dot h3-d2" /><span className="h3-dot h3-d3" />
      </div>
    </div>
  );
}
