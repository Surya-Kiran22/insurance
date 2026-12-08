import { Navigate, Outlet } from "react-router-dom";
import { useAuth } from "../lib/auth";
import PendingApproval from "../pages/PendingApproval";
import ChangePassword from "../pages/ChangePassword";

// UI guards only. The API enforces the same rules on every request.
export function RequireStaff() {
  const { me, loading } = useAuth();
  if (loading) return <p role="status" className="center">Loading...</p>;
  if (!me) return <Navigate to="/staff-login" replace />;
  if (me.kind !== "staff") return <Navigate to="/403" replace />;
  if (me.status !== "active") return <PendingApproval />;
  if (me.mustChangePassword) return <ChangePassword />;
  return <Outlet />;
}

export function RequireUser() {
  const { me, loading } = useAuth();
  if (loading) return <p role="status" className="center">Loading...</p>;
  if (!me) return <Navigate to="/login" replace />;
  if (me.kind === "staff") return <Navigate to="/dashboard" replace />;
  return <Outlet />;
}

export default RequireStaff;
