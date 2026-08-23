import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useState } from 'react';
import { useAuth } from './context/AuthContext';
import Sidebar from './components/Sidebar';
import MobileHeader from './components/MobileHeader';
import AlertToast from './components/AlertToast';

// Pages
import Landing from './pages/Landing';
import Login from './pages/Login';
import Signup from './pages/Signup';
import ForgotPassword from './pages/ForgotPassword';
import ChangePassword from './pages/ChangePassword';
import Vehicles from './pages/Vehicles';
import Cameras from './pages/Cameras';
import Logs from './pages/Logs';
import LiveMap from './pages/LiveMap';
import Alerts from './pages/Alerts';
import Forbidden from './pages/Forbidden';
import ManualEntry from './pages/guard/ManualEntry';
import AnprScan from './pages/AnprScan';
import AdminDashboard from './pages/Admin/Dashboard';
// Note: Old Dashboard.jsx renamed to GuardDashboard for guard-specific view
import GuardDashboard from './pages/Dashboard';

// ── Layout wrappers ──────────────────────────────────────────────────────────

function PrivateLayout({ children }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  return (
    <div className="layout">
      <MobileHeader onToggleSidebar={() => setSidebarOpen(true)} />
      <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      {children}
      <AlertToast />
    </div>
  );
}

// ── Route guards ─────────────────────────────────────────────────────────────

/**
 * RequireAuth — redirects to /login if not authenticated.
 * Shows a blank screen while the /me check is in-flight (loading).
 */
function RequireAuth({ children }) {
  const { token, loading } = useAuth();
  if (loading) return null; // wait for hydration
  return token ? children : <Navigate to="/login" replace />;
}

/**
 * RequireRole — redirects to /forbidden if the user's role doesn't match.
 * Accepts a single role string or an array of accepted roles.
 */
function RequireRole({ role, children }) {
  const { user, token, loading } = useAuth();
  if (loading) return null;
  if (!token) return <Navigate to="/login" replace />;
  const allowed = Array.isArray(role) ? role : [role];
  if (!allowed.includes(user?.role)) return <Navigate to="/forbidden" replace />;
  return children;
}

/**
 * RedirectByRole — used on the root/login/signup routes to send each role to
 * their respective home page after login.
 */
function RedirectByRole({ fallback }) {
  const { user, token, loading } = useAuth();
  if (loading) return null;
  if (!token) return fallback;
  if (user?.role === 'GUARD') return <Navigate to="/guard/manual-entry" replace />;
  return <Navigate to="/admin" replace />;
}

// ── App ──────────────────────────────────────────────────────────────────────

export default function App() {
  const { login, logout } = useAuth();

  return (
    <BrowserRouter>
      <Routes>
        {/* Public routes — redirect to home if already authenticated */}
        <Route path="/" element={<RedirectByRole fallback={<Landing />} />} />
        <Route path="/login" element={<RedirectByRole fallback={<Login onLogin={login} />} />} />
        <Route path="/signup" element={<RedirectByRole fallback={<Signup onLogin={login} />} />} />
        <Route path="/forgot-password" element={<RedirectByRole fallback={<ForgotPassword />} />} />

        {/* 403 page — accessible to anyone */}
        <Route path="/forbidden" element={<Forbidden />} />

        {/* ── Admin & Guard Shared Routes ──────────────────────────────────────── */}
        <Route path="/dashboard" element={
          <RequireRole role={['ADMIN', 'GUARD']}><PrivateLayout><GuardDashboard /></PrivateLayout></RequireRole>
        } />
        <Route path="/admin" element={
          <RequireRole role="ADMIN"><PrivateLayout><AdminDashboard /></PrivateLayout></RequireRole>
        } />
        <Route path="/logs" element={
          <RequireRole role={['ADMIN', 'GUARD']}><PrivateLayout><Logs /></PrivateLayout></RequireRole>
        } />
        <Route path="/live-map" element={
          <RequireRole role={['ADMIN', 'GUARD']}><PrivateLayout><LiveMap /></PrivateLayout></RequireRole>
        } />
        <Route path="/alerts" element={
          <RequireRole role={['ADMIN', 'GUARD']}><PrivateLayout><Alerts /></PrivateLayout></RequireRole>
        } />
        {/* AI plate scanner — same audience as manual gate entry */}
        <Route path="/anpr" element={
          <RequireRole role={['ADMIN', 'GUARD']}><PrivateLayout><AnprScan /></PrivateLayout></RequireRole>
        } />

        {/* ── Admin-only routes ─────────────────────────────────────────── */}
        <Route path="/vehicles" element={
          <RequireRole role="ADMIN"><PrivateLayout><Vehicles /></PrivateLayout></RequireRole>
        } />
        <Route path="/cameras" element={
          <RequireRole role="ADMIN"><PrivateLayout><Cameras /></PrivateLayout></RequireRole>
        } />
        <Route path="/change-password" element={
          <RequireAuth><PrivateLayout><ChangePassword onLogout={logout} /></PrivateLayout></RequireAuth>
        } />

        {/* ── Guard-only routes ─────────────────────────────────────────── */}
        <Route path="/guard/manual-entry" element={
          <RequireRole role="GUARD"><PrivateLayout><ManualEntry /></PrivateLayout></RequireRole>
        } />

        {/* Catch-all */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
