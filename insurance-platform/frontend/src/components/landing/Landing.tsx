import { Link } from "react-router-dom";
import Reveal from "../Reveal";
import Hero3D from "./Hero3D";

export type LandingData = {
  eyebrow: string;
  title: string;
  lead: string;
  primary: { label: string; to: string };
  secondary?: { label: string; to: string };
  features: Array<{ title: string; text: string }>;
  stepsTitle: string;
  steps: Array<{ title: string; text: string }>;
  faq: Array<{ q: string; a: string }>;
  closing: string;
};

// One page template for every audience, so the look and structure stay the same.
export default function Landing({ d }: { d: LandingData }) {
  return (
    <div className="landing">
      <section className="l-hero">
        <div className="l-hero-text">
          <p className="eyebrow">{d.eyebrow}</p>
          <h1>{d.title}</h1>
          <p className="lead">{d.lead}</p>
          <div className="actions">
            <Link className="btn" to={d.primary.to}>{d.primary.label}</Link>
            {d.secondary && <Link className="btn secondary" to={d.secondary.to}>{d.secondary.label}</Link>}
          </div>
        </div>
        <Hero3D />
      </section>

      <section aria-labelledby="why">
        <Reveal><h2 id="why" className="l-h2">Why register here</h2></Reveal>
        <div className="l-features">
          {d.features.map((f, i) => (
            <Reveal key={f.title} delay={i * 80} as="article" className="l-feature">
              <span className="l-num" aria-hidden="true">{String(i + 1).padStart(2, "0")}</span>
              <h3>{f.title}</h3><p>{f.text}</p>
            </Reveal>
          ))}
        </div>
      </section>

      <section aria-labelledby="how">
        <Reveal><h2 id="how" className="l-h2">{d.stepsTitle}</h2></Reveal>
        <ol className="l-steps">
          {d.steps.map((s, i) => (
            <Reveal key={s.title} delay={i * 90} as="li" className="l-step">
              <span className="l-step-n" aria-hidden="true">{i + 1}</span>
              <div><h3>{s.title}</h3><p>{s.text}</p></div>
            </Reveal>
          ))}
        </ol>
      </section>

      <section aria-labelledby="faq">
        <Reveal><h2 id="faq" className="l-h2">Questions</h2></Reveal>
        <div className="l-faq">
          {d.faq.map((f) => (
            <Reveal key={f.q}><details><summary>{f.q}</summary><p>{f.a}</p></details></Reveal>
          ))}
        </div>
      </section>

      <Reveal as="section" className="l-cta">
        <h2>{d.closing}</h2>
        <Link className="btn light" to={d.primary.to}>{d.primary.label}</Link>
      </Reveal>
    </div>
  );
}
