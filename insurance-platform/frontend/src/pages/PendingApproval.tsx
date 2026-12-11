import { useAuth } from "../lib/auth";
import { ROLE_LABEL } from "../lib/permissions";

// Unapproved staff see nothing but this: no menus, no data.
export default function PendingApproval() {
  const { me, logout } = useAuth();
  const waiting = me?.role === "clerk" ? "your reporting manager" : "a Super Admin";
  return (
    <div className="card" style={{ maxWidth: 480, margin: "48px auto", textAlign: "center" }}>
      <h1 style={{ marginTop: 0 }}>Pending approval</h1>
      <p>
        Your {ROLE_LABEL[me?.role ?? ""] ?? "staff"} account is waiting for approval by {waiting}.
        You can sign in again once it has been approved.
      </p>
      <button className="btn secondary" onClick={() => void logout()}>Sign out</button>
    </div>
  );
}
