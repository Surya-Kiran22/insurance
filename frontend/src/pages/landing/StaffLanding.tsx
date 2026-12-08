import { Link } from "react-router-dom";
import Reveal from "../../components/Reveal";
import Hero3D from "../../components/landing/Hero3D";

const ROLES = [
  { name: "Super Admin", text: "Full control. Creates managers, approves supervisors, grants time-limited access, reads the audit log and exports reports.", tag: "Director / developer" },
  { name: "Manager", text: "Creates supervisors and approves clerks. Gives the second-level approval and decides which fields an edit ticket may change. Manages offers and videos.", tag: "2nd-level approval" },
  { name: "Supervisor", text: "Creates clerks for the team and gives the first-level approval. Raises edit tickets when an approved record needs a correction.", tag: "1st-level approval" },
  { name: "Clerk", text: "Checks each application: reads every detail and document, flags problems, returns it to the applicant or confirms it is correct.", tag: "Verification" },
];

export default function StaffLanding() {
  return (
    <div className="landing">
      <section className="l-hero">
        <div className="l-hero-text">
          <p className="eyebrow">For our team</p>
          <h1>One workflow, four clear roles</h1>
          <p className="lead">Each person sees and does only what their role allows. Every action is written to a log that cannot be edited.</p>
          <div className="actions"><Link className="btn" to="/staff-login">Admin Login</Link></div>
        </div>
        <Hero3D />
      </section>
      <section aria-labelledby="roles">
        <Reveal><h2 id="roles" className="l-h2">Roles</h2></Reveal>
        <div className="l-features">
          {ROLES.map((r, i) => (
            <Reveal key={r.name} delay={i * 80} as="article" className="l-feature">
              <span className="l-tag">{r.tag}</span><h3>{r.name}</h3><p>{r.text}</p>
            </Reveal>
          ))}
        </div>
      </section>
      <Reveal as="section" className="l-cta">
        <h2>Staff accounts are created by invitation only</h2>
        <Link className="btn light" to="/staff-login">Admin Login</Link>
      </Reveal>
    </div>
  );
}
