import { useAuth } from "../lib/auth";
import { ROLE_LABEL } from "../lib/permissions";

const BLURB: Record<string, string> = {
  super_admin: "Create managers, approve supervisors and manage rights.",
  manager: "Create supervisors, approve clerks and manage rights for your team.",
  supervisor: "Create clerks for your team. They start once your reporting manager approves them.",
  clerk: "Open Applications, claim one, check every detail and document, then confirm or return it to the applicant.",
};

export default function DashboardHome() {
  const { me } = useAuth();
  if (!me) return null;
  const perms = [...me.perms].sort();
  const time = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

  return (
    <>
      <h1>Staff Dashboard</h1>
      <p className="dash-sub">{BLURB[me.role ?? ""]}</p>

      <section className="cmd" aria-label="Account status">
        <h3>Command panel: account</h3>
        <div className="cmd-row">
          <span className="chip ok">Role: {ROLE_LABEL[me.role ?? "clerk"]}</span>
          <span className={`chip ${me.status === "active" ? "ok" : "wait"}`}>Status: {me.status.toUpperCase()}</span>
          <span className="chip outline">Signed in: <span className="mono">&nbsp;{time}</span></span>
        </div>
      </section>

      <h2 className="dash-h2">Account details</h2>
      <table className="kv">
        <tbody>
          <tr><th scope="row">Name</th><td>{me.fullName ?? "-"}</td></tr>
          <tr><th scope="row">Email</th><td className="mono">{me.email}</td></tr>
          <tr><th scope="row">Role</th><td className="mono">{me.role}</td></tr>
          <tr>
            <th scope="row">Rights</th>
            <td>
              {me.role === "super_admin" ? <span className="tag">all</span>
                : perms.length ? perms.map((p) => <span className="tag mono" key={p}>{p}</span>) : "None assigned"}
            </td>
          </tr>
        </tbody>
      </table>
    </>
  );
}
