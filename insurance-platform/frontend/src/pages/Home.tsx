import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { cachedGet } from "../lib/api";
import Reveal from "../components/Reveal";
import Hero3D from "../components/landing/Hero3D";

type Content = { offers: Array<{ id: string; title: string | null; body: string }>; video: { id: string; title: string | null; video_id: string } | null };

const AUDIENCES = [
  { to: "/customers", title: "Customers", text: "Register in minutes and choose when you would like a call.", cta: "Learn more" },
  { to: "/agents", title: "Agents", text: "Upload your documents once. We verify them and keep you posted.", cta: "Learn more" },
  { to: "/staff-roles", title: "Our team", text: "Four roles, two approval levels, a complete audit trail.", cta: "See roles" },
];

export default function Home() {
  const [c, setC] = useState<Content | null>(() => cachedGet<Content>("/api/public/content", 60_000) ?? null);
  useEffect(() => {
    const first = cachedGet<Content>("/api/public/content", 60_000, setC);
    if (first) setC(first);
    const t = setTimeout(() => setC((cur) => cur ?? { offers: [], video: null }), 20_000); // never leave the box loading forever
    return () => clearTimeout(t);
  }, []);
  const hasOffers = !!c && c.offers.length > 0;

  return (
    <div className="landing">
      <div className={hasOffers ? "home-grid" : undefined}>
        <section className="l-hero">
          <div className="l-hero-text">
            <p className="eyebrow">Insurance onboarding</p>
            <h1>Verified registration, from first form to final approval</h1>
            <p className="lead">Register as a customer or an agent. Every application is checked by our team, and you can follow its progress at any time.</p>
            <div className="actions">
              <Link className="btn" to="/register/customer">Register as customer</Link>
              <Link className="btn secondary" to="/register/agent">Register as agent</Link>
            </div>
            <p className="hint">Already registered? <Link to="/login">Sign in</Link></p>
          </div>
          <Hero3D />
        </section>

        {hasOffers && (
          <aside className="offers" aria-label="Offers">
            <h2>Offers</h2>
            {c!.offers.map((o) => <div key={o.id} className="offer">{o.title && <strong>{o.title}</strong>}<p>{o.body}</p></div>)}
          </aside>
        )}
      </div>

      <section aria-labelledby="who">
        <Reveal><h2 id="who" className="l-h2">Who is it for</h2></Reveal>
        <div className="l-features">
          {AUDIENCES.map((a, i) => (
            <Reveal key={a.to} delay={i * 80} as="article" className="l-feature tilt">
              <h3>{a.title}</h3><p>{a.text}</p>
              <Link to={a.to}>{a.cta} <span aria-hidden="true">→</span></Link>
            </Reveal>
          ))}
        </div>
      </section>

      <section aria-labelledby="flow">
        <Reveal><h2 id="flow" className="l-h2">How an application moves</h2></Reveal>
        <ol className="l-steps">
          {["You submit the form", "A clerk checks every detail and document", "A supervisor gives first-level approval", "A manager gives second-level approval"].map((t, i) => (
            <Reveal key={t} delay={i * 90} as="li" className="l-step"><span className="l-step-n" aria-hidden="true">{i + 1}</span><div><h3>{t}</h3></div></Reveal>
          ))}
        </ol>
      </section>

      {c?.video && (
        <section className="videobox" aria-label="Video">
          {c.video.title && <h2>{c.video.title}</h2>}
          <div className="video-frame">
            <iframe title={c.video.title ?? "Video"} loading="lazy" allowFullScreen
              src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(c.video.video_id)}`}
              sandbox="allow-scripts allow-same-origin allow-presentation" referrerPolicy="strict-origin-when-cross-origin" />
          </div>
        </section>
      )}
    </div>
  );
}
