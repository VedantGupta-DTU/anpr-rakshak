import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, Car, Camera, ClipboardList,
  LogOut, X, KeyRound, Bell, Map, ClipboardPen, Shield, Gauge, ScanLine
} from 'lucide-react';
import { logout as apiLogout } from '../api';
import { useAuth } from '../context/AuthContext';

// ── Nav definitions by role ───────────────────────────────────────────────────

const ADMIN_NAV = [
  { to: '/admin',     icon: Gauge,           label: 'Admin Panel' },
  { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/vehicles',  icon: Car,             label: 'Vehicles' },
  { to: '/cameras',   icon: Camera,          label: 'Cameras' },
  { to: '/anpr',      icon: ScanLine,        label: 'AI Plate Scanner' },
  { to: '/logs',      icon: ClipboardList,   label: 'Entry/Exit Logs' },
  { to: '/alerts',    icon: Bell,            label: 'Alerts' },
  { to: '/live-map',  icon: Map,             label: 'Live Map' },
];

const GUARD_NAV = [
  { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/anpr',      icon: ScanLine,        label: 'AI Plate Scanner' },
  { to: '/guard/manual-entry', icon: ClipboardPen, label: 'Manual Entry' },
  { to: '/logs',      icon: ClipboardList,   label: 'Entry/Exit Logs' },
  { to: '/alerts',    icon: Bell,            label: 'Alerts' },
  { to: '/live-map',  icon: Map,             label: 'Live Map' },
];

// ─────────────────────────────────────────────────────────────────────────────

export default function Sidebar({ isOpen, onClose }) {
  const navigate = useNavigate();
  const { user, logout } = useAuth();

  const email    = user?.email || '';
  const initials = email[0]?.toUpperCase() || '?';
  const roleLabel = user?.role === 'GUARD' ? 'Gate Guard' : 'Admin';
  const nav = user?.role === 'GUARD' ? GUARD_NAV : ADMIN_NAV;

  async function handleLogout() {
    try { await apiLogout(); } catch { }
    logout();
    navigate('/login');
  }

  function handleNavClick() {
    if (onClose) onClose();
  }

  return (
    <>
      {/* Backdrop overlay for mobile */}
      <div
        className={`sidebar-backdrop ${isOpen ? 'visible' : ''}`}
        onClick={onClose}
        aria-hidden="true"
      />

      <aside className={`sidebar ${isOpen ? 'open' : ''}`}>
        <button className="sidebar-close-btn" onClick={onClose} aria-label="Close sidebar">
          <X size={20} />
        </button>

        <div className="sidebar-logo">
          <img src="/dtu-logo.png" alt="DTU" />
          <div className="sidebar-logo-text">
            <h2>DTU Rakshak</h2>
            <span>Campus Security</span>
          </div>
        </div>

        {/* Role badge */}
        <div style={{ padding: '4px 12px 8px' }}>
          <span
            className={`badge ${user?.role === 'GUARD' ? 'amber' : 'blue'}`}
            style={{ fontSize: 10, letterSpacing: '0.06em', textTransform: 'uppercase' }}
          >
            <Shield size={10} />
            {roleLabel}
          </span>
        </div>

        <nav className="sidebar-nav">
          <div className="nav-section">Navigation</div>
          {nav.map(({ to, icon: Icon, label }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
              onClick={handleNavClick}
            >
              <Icon /> {label}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-user">
            <div className="sidebar-user-avatar">{initials}</div>
            <div className="sidebar-user-info">
              <h4>{roleLabel}</h4>
              <span style={{ fontSize: 11, opacity: 0.7 }}>{email}</span>
            </div>
          </div>
          <NavLink
            to="/change-password"
            className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
            onClick={handleNavClick}
            style={{ fontSize: 13, margin: '4px 0' }}
          >
            <KeyRound size={16} /> Change Password
          </NavLink>
          <button className="logout-btn" onClick={handleLogout}>
            <LogOut size={14} style={{ marginRight: 6, verticalAlign: 'middle' }} />
            Sign Out
          </button>
        </div>
      </aside>
    </>
  );
}

