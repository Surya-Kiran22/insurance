import { lazy, Suspense, useEffect, useState } from "react";
import { Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import { RequireStaff, RequireUser } from "./components/RequireStaff";
import { api } from "./lib/api";
import Home from "./pages/Home";
import CustomerLanding from "./pages/landing/CustomerLanding";
import AgentLanding from "./pages/landing/AgentLanding";
import StaffLanding from "./pages/landing/StaffLanding";
import CustomerRegister from "./pages/CustomerRegister";
import UserLogin from "./pages/UserLogin";
import StaffLogin from "./pages/StaffLogin";
import VerifyEmail from "./pages/VerifyEmail";
import Maintenance from "./pages/Maintenance";
import { Privacy, Terms } from "./pages/Legal";
import { Forbidden, NotFound, ServerError } from "./pages/StatusPages";
import DashboardLayout from "./pages/DashboardLayout";
import DashboardHome from "./pages/DashboardHome";

// Heavier screens load on demand so the public pages stay light.
const AgentRegister = lazy(() => import("./pages/AgentRegister"));
const Account = lazy(() => import("./pages/Account"));
const StaffManagement = lazy(() => import("./pages/StaffManagement"));
const Applications = lazy(() => import("./pages/Applications"));
const Monitor = lazy(() => import("./pages/Monitor"));
const ApplicationDetail = lazy(() => import("./pages/ApplicationDetail"));
const Tickets = lazy(() => import("./pages/Tickets"));
const Content = lazy(() => import("./pages/Content"));
const Audit = lazy(() => import("./pages/Audit"));
const Grants = lazy(() => import("./pages/Grants"));
const Health = lazy(() => import("./pages/Health"));

const Wait = <p role="status" className="center">Loading...</p>;

export default function App() {
  const [maint, setMaint] = useState(false);
  useEffect(() => { api<{ maintenance: boolean }>("/api/public/status", {}, 0).then((s) => setMaint(s.maintenance)).catch(() => undefined); }, []);
  return (
    <Suspense fallback={Wait}>
      <Routes>
        <Route element={<RequireStaff />}>
          <Route path="dashboard" element={<DashboardLayout />}>
            <Route index element={<DashboardHome />} />
            <Route path="staff" element={<StaffManagement />} />
            <Route path="applications" element={<Applications />} />
            <Route path="applications/:appNo" element={<ApplicationDetail />} />
            <Route path="monitor" element={<Monitor />} />
            <Route path="tickets" element={<Tickets />} />
            <Route path="content" element={<Content />} />
            <Route path="audit" element={<Audit />} />
            <Route path="grants" element={<Grants />} />
            <Route path="health" element={<Health />} />
          </Route>
        </Route>
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="customers" element={<CustomerLanding />} />
          <Route path="agents" element={<AgentLanding />} />
          <Route path="staff-roles" element={<StaffLanding />} />
          <Route path="register/customer" element={maint ? <Maintenance /> : <CustomerRegister />} />
          <Route path="register/agent" element={maint ? <Maintenance /> : <AgentRegister />} />
          <Route path="login" element={maint ? <Maintenance /> : <UserLogin />} />
          <Route path="verify-email" element={<VerifyEmail />} />
          <Route element={<RequireUser />}><Route path="account" element={<Account />} /></Route>
          <Route path="staff-login" element={<StaffLogin />} />
          <Route path="privacy" element={<Privacy />} />
          <Route path="terms" element={<Terms />} />
          <Route path="403" element={<Forbidden />} />
          <Route path="500" element={<ServerError />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
