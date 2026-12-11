import { useEffect, useRef, useState, type ReactNode } from "react";

// Fades and lifts its children into view the first time they scroll on screen.
// Without IntersectionObserver, or with "reduce motion" set, content is simply shown.
export default function Reveal({ children, delay = 0, as: Tag = "div", className = "" }: { children: ReactNode; delay?: number; as?: "div" | "section" | "li" | "article"; className?: string }) {
  const ref = useRef<HTMLElement | null>(null);
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === "undefined" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

  useEffect(() => {
    const el = ref.current;
    if (seen || !el) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect(); }
    }, { threshold: 0.12 });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);

  return (
    <Tag ref={ref as never} className={`reveal ${seen ? "in" : ""} ${className}`} style={{ transitionDelay: `${delay}ms` }}>
      {children}
    </Tag>
  );
}
