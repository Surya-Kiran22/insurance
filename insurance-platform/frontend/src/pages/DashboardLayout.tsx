import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../lib/auth";

// Full-screen shell: sidebar + main panel (no public header/footer).
export default function DashboardLayout() {
  const { can, me, logout } = useAuth();
  return (
    <div className="dash">
      <aside className="dash-side">
        <div className="dash-brand">Insurance Admin</div>
        <nav className="dash-nav" aria-label="Dashboard">
          <NavLink to="/dashboard" end>Overview</NavLink>
          {can("registrations", "view") && <NavLink to="/dashboard/applications">Applications</NavLink>}
          {can("registrations", "view") && me?.role !== "clerk" && <NavLink to="/dashboard/monitor">Corrections</NavLink>}
          {can("registrations", "view") && me?.role !== "clerk" && <NavLink to="/dashboard/tickets">Tickets</NavLink>}
          {can("staff", "view") && me?.role !== "clerk" && <NavLink to="/dashboard/staff">Staff</NavLink>}
          {(me?.role === "manager" || me?.role === "super_admin") && (can("offers", "view") || can("videos", "view")) && <NavLink to="/dashboard/content">Site content</NavLink>}
          {can("audit", "view") && <NavLink to="/dashboard/audit">Audit log</NavLink>}
          {me?.role === "super_admin" && <NavLink to="/dashboard/grants">Access rights</NavLink>}
          {me?.role === "super_admin" && <NavLink to="/dashboard/health">System health</NavLink>}
          <span className="spacer" />
          <button type="button" onClick={() => void logout()}>Sign out</button>
        </nav>
      </aside>
      <main className="dash-main">
        <div className="dash-panel">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
