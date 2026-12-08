import { useEffect, useState } from "react";
import { Link, Outlet } from "react-router-dom";
import { API_URL } from "../lib/api";
import { useAuth } from "../lib/auth";

const SUPPORT_EMAIL = import.meta.env.VITE_SUPPORT_EMAIL as string | undefined;
const SUPPORT_PHONE = import.meta.env.VITE_SUPPORT_PHONE as string | undefined;
const COMPANY = (import.meta.env.VITE_COMPANY_NAME as string | undefined) ?? "Insurance Platform";

// Free hosting puts the server to sleep when idle. We ping /health on load and tell the visitor while it wakes.
function useServerStatus() {
  const [waking, setWaking] = useState(false);
  const [offline, setOffline] = useState(!navigator.onLine);
  useEffect(() => {
    let done = false;
    const t = setTimeout(() => { if (!done) setWaking(true); }, 2500);
    fetch(`${API_URL}/health`).catch(() => undefined).finally(() => { done = true; clearTimeout(t); setWaking(false); });
    const on = () => setOffline(false), off = () => setOffline(true);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    return () => { clearTimeout(t); window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  return { waking, offline };
}

export default function Layout() {
  const { waking, offline } = useServerStatus();
  const { me } = useAuth();
  return (
    <div className="shell">
      {offline && <div className="banner bad" role="alert">You are offline. Your entries on this page are kept; reconnect to continue.</div>}
      {!offline && waking && <div className="banner wait" role="status">Waking up the server, this can take up to a minute the first time...</div>}
      <header className="top">
        <div className="bar">
          <Link to="/" className="brand">{COMPANY}</Link>
          <nav aria-label="Main">
            <Link to="/customers">Customers</Link>
            <Link to="/agents">Agents</Link>
            <Link to="/staff-roles">Our team</Link>
            <Link className="nav-cta" to="/register/customer">Register</Link>
            {me && me.kind !== "staff" ? <Link to="/account">My account</Link> : !me && <Link to="/login">Sign in</Link>}
          </nav>
        </div>
      </header>
      <main>
        <Outlet />
      </main>
      <footer className="site">
        <div className="cols">
          <div><strong>{COMPANY}</strong><p>Agent and customer registration with verified onboarding.</p></div>
          <div>
            <strong>Contact and grievances</strong>
            {SUPPORT_EMAIL || SUPPORT_PHONE ? (
              <p>{SUPPORT_EMAIL && <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>}{SUPPORT_EMAIL && SUPPORT_PHONE && <br />}{SUPPORT_PHONE}</p>
            ) : <p>Set VITE_SUPPORT_EMAIL and VITE_SUPPORT_PHONE to show your contact details here.</p>}
          </div>
          <div><strong>Policies</strong><p><Link to="/privacy">Privacy policy</Link><br /><Link to="/terms">Terms of use</Link></p></div>
        </div>
        <div className="bottom">
          <div className="row">
            <span>© {new Date().getFullYear()} {COMPANY}</span>
            <Link className="admin-link" to="/staff-login">Admin Login</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
