/**
 * AdminDashboard.jsx — Administrative Control Center
 *
 * Enhanced dashboard for ADMIN users with:
 * - System overview statistics
 * - Guard user management
 * - Camera network status
 * - Vehicle analytics
 * - Quick actions
 */

import { useEffect, useState } from 'react';
import {
  Users, Shield, Camera, Car, ClipboardList, AlertTriangle,
  Plus, Search, Pencil, Trash2, RefreshCw, Activity, Database,
  BarChart3, PieChart as PieChartIcon, Bell, Settings, TrendingUp
} from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts';
import { getVehicles, getCameras, getLogs } from '../../api';
import { getGuards, createGuard, updateGuard, deleteGuard } from '../../api/admin.service';

const COLORS = ['#27AE60', '#e74c3c', '#f39c12', '#2980b9', '#9b59b6'];

export default function AdminDashboard() {
  // ── Stats ───────────────────────────────────────────────────────
  const [stats, setStats] = useState({
    vehicles: 0, cameras: 0, active: 0, unauthorized: 0, guards: 0,
  });
  const [loading, setLoading] = useState(true);

  // ── Guards Management ───────────────────────────────────────────
  const [guards, setGuards] = useState([]);
  const [guardSearch, setGuardSearch] = useState('');
  const [guardModal, setGuardModal] = useState(null); // null | 'add' | 'edit'
  const [guardForm, setGuardForm] = useState({
    email: '', password: '', role: 'GUARD',
  });
  const [guardSaving, setGuardSaving] = useState(false);
  const [guardError, setGuardError] = useState('');
  const [deleteGuardId, setDeleteGuardId] = useState(null);

  // ── Analytics Data ──────────────────────────────────────────────
  const [weeklyData, setWeeklyData] = useState([]);
  const [vehicleTypeData, setVehicleTypeData] = useState([]);
  const [cameraStatus, setCameraStatus] = useState({ online: 0, offline: 0 });

  // ── Load all data ─────────────────────────────────────────────
  useEffect(() => {
    async function load() {
      try {
        const [vehiclesRes, camerasRes, logsRes, guardsRes] = await Promise.all([
          getVehicles({ limit: 1 }),
          getCameras(),
          getLogs({ limit: 100 }),
          getGuards().catch(() => ({ data: { data: [] } })), // soft fail if no admin endpoints
        ]);

        const logs = logsRes.data.data.logs;

        setStats({
          vehicles: vehiclesRes.data.data.total,
          cameras: camerasRes.data.data.length,
          active: logsRes.data.data.count || logs.filter(l => l.logType === 'ENTRY').length,
          unauthorized: logs.filter(l => !l.isAuthorized).length,
          guards: guardsRes.data.data.length,
        });

        setGuards(guardsRes.data.data || []);

        // Build weekly activity chart
        const byDay = {};
        logs.forEach(l => {
          const d = new Date(l.entryTime).toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
          byDay[d] = (byDay[d] || 0) + 1;
        });
        setWeeklyData(Object.entries(byDay).slice(-7).map(([date, count]) => ({ date, count })));

        // Build vehicle type distribution
        const typeCounts = {};
        const vehicles = vehiclesRes.data.data.vehicles || [];
        vehicles.forEach(v => {
          typeCounts[v.vehicleType] = (typeCounts[v.vehicleType] || 0) + 1;
        });
        setVehicleTypeData(
          Object.entries(typeCounts).map(([type, count]) => ({ name: type, value: count }))
        );

        // Camera status (mock based on type for now)
        const camData = camerasRes.data.data;
        const onlineCams = camData.filter(c => c.cameraType === 'ENTRY' || c.cameraType === 'EXIT').length;
        setCameraStatus({ online: onlineCams, offline: camData.length - onlineCams });
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  // ── Guard CRUD ────────────────────────────────────────────────
  function openAddGuard() {
    setGuardForm({ email: '', password: '', role: 'GUARD' });
    setGuardError('');
    setGuardModal('add');
  }

  function openEditGuard(g) {
    setGuardForm({ email: g.email, password: '', role: g.role, id: g.id });
    setGuardError('');
    setGuardModal('edit');
  }

  async function handleGuardSave(e) {
    e.preventDefault();
    setGuardSaving(true);
    setGuardError('');
    try {
      if (guardModal === 'add') await createGuard(guardForm);
      else await updateGuard(guardForm.id, guardForm);
      setGuardModal(null);
      const res = await getGuards();
      setGuards(res.data.data || []);
    } catch (err) {
      setGuardError(err.response?.data?.message || 'Failed to save');
    } finally {
      setGuardSaving(false);
    }
  }

  async function handleDeleteGuard() {
    try {
      await deleteGuard(deleteGuardId);
      setDeleteGuardId(null);
      const res = await getGuards();
      setGuards(res.data.data || []);
    } catch { }
  }

  const filteredGuards = guardSearch
    ? guards.filter(g => g.email.toLowerCase().includes(guardSearch.toLowerCase()))
    : guards;

  // ── Stat cards ───────────────────────────────────────────────
  const statCards = [
    { label: 'Registered Vehicles', value: stats.vehicles, icon: Car, cls: 'green' },
    { label: 'Campus Cameras', value: stats.cameras, icon: Camera, cls: 'blue' },
    { label: 'Active Now', value: stats.active, icon: Activity, cls: 'amber' },
    { label: 'Gate Guards', value: stats.guards, icon: Users, cls: 'purple' },
  ];

  return (
    <div className="main">
      {/* ── Topbar ─────────────────────────────────────────────── */}
      <div className="topbar">
        <div>
          <h2>
            <Shield size={22} style={{ verticalAlign: 'middle', marginRight: 8, color: 'var(--blue)' }} />
            Admin Control Center
          </h2>
          <p>Manage campus security operations — {stats.guards} guards, {stats.cameras} cameras, {stats.vehicles} registered vehicles</p>
        </div>
        <img src="/dtu-logo.png" alt="DTU" className="topbar-logo" />
      </div>

      {/* ── Stats Grid ─────────────────────────────────────────── */}
      <div className="stats-grid">
        {statCards.map(({ label, value, icon: Icon, cls }) => (
          <div key={label} className="card stat-card">
            <div className={`stat-icon ${cls}`}>
              <Icon />
            </div>
            <div className="stat-info">
              <h3>{loading ? '—' : value}</h3>
              <p>{label}</p>
            </div>
          </div>
        ))}
      </div>

      {/* ── Analytics Section ───────────────────────────────────── */}
      <div className="charts-grid">
        {/* Weekly Activity Bar Chart */}
        <div className="card">
          <div className="card-header-row">
            <h3>
              <BarChart3 size={16} style={{ verticalAlign: 'middle', marginRight: 6 }} />
              Weekly Vehicle Activity
            </h3>
            <span className="records-count">{weeklyData.length} days</span>
          </div>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={weeklyData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
              <XAxis dataKey="date" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} allowDecimals={false} />
              <Tooltip />
              <Bar dataKey="count" fill="#27AE60" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Vehicle Type Distribution */}
        <div className="card">
          <div className="card-header-row">
            <h3>
              <PieChartIcon size={16} style={{ verticalAlign: 'middle', marginRight: 6 }} />
              Vehicle Distribution
            </h3>
          </div>
          <ResponsiveContainer width="100%" height={220}>
            <PieChart>
              <Pie
                data={vehicleTypeData}
                cx="50%"
                cy="50%"
                innerRadius={45}
                outerRadius={80}
                dataKey="value"
                label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                labelLine={false}
                fontSize={11}
              >
                {vehicleTypeData.map((_, i) => (
                  <Cell key={i} fill={COLORS[i % COLORS.length]} />
                ))}
              </Pie>
              <Tooltip />
            </PieChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* ── Guard Management ────────────────────────────────────── */}
      <div className="card">
        <div className="card-header-row">
          <h3>
            <Users size={16} style={{ verticalAlign: 'middle', marginRight: 6, color: 'var(--muted)' }} />
            Gate Guard Users
          </h3>
          <button className="btn btn-primary" onClick={openAddGuard}>
            <Plus size={16} /> Add Guard
          </button>
        </div>

        <div className="toolbar">
          <div className="search-wrap">
            <Search />
            <input
              className="search-input"
              placeholder="Search guards by email…"
              value={guardSearch}
              onChange={e => setGuardSearch(e.target.value)}
            />
          </div>
          <span className="records-count">{filteredGuards.length} guard{filteredGuards.length !== 1 && 's'}</span>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Email</th>
                <th>Role</th>
                <th>Created At</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredGuards.length === 0 ? (
                <tr>
                  <td colSpan={4}>
                    <div className="empty" style={{ padding: '40px 20px' }}>
                      <Users size={32} style={{ opacity: 0.4, marginBottom: 8 }} />
                      <p>No guard users registered yet</p>
                    </div>
                  </td>
                </tr>
              ) : filteredGuards.map(g => (
                <tr key={g.id}>
                  <td>
                    <span className="cell-bold">{g.email}</span>
                  </td>
                  <td>
                    <span className="badge blue">{g.role}</span>
                  </td>
                  <td className="cell-sm">
                    {g.createdAt ? new Date(g.createdAt).toLocaleDateString('en-IN') : '—'}
                  </td>
                  <td>
                    <div className="actions-row">
                      <button
                        className="btn btn-secondary btn-icon"
                        onClick={() => openEditGuard(g)}
                        title="Edit guard"
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        className="btn btn-danger btn-icon"
                        onClick={() => setDeleteGuardId(g.id)}
                        title="Delete guard"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Quick Actions Card ──────────────────────────────────── */}
      <div className="card" style={{ marginTop: 24 }}>
        <div className="card-header-row">
          <h3>
            <Settings size={16} style={{ verticalAlign: 'middle', marginRight: 6, color: 'var(--muted)' }} />
            Quick Actions
          </h3>
        </div>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <a href="/vehicles" className="btn btn-secondary">
            <Car size={16} /> Manage Vehicles
          </a>
          <a href="/cameras" className="btn btn-secondary">
            <Camera size={16} /> Manage Cameras
          </a>
          <a href="/alerts" className="btn btn-secondary">
            <Bell size={16} /> View Alerts
          </a>
          <a href="/logs" className="btn btn-secondary">
            <ClipboardList size={16} /> Entry/Exit Logs
          </a>
        </div>
      </div>

      {/* ── Add/Edit Guard Modal ────────────────────────────────── */}
      {(guardModal === 'add' || guardModal === 'edit') && (
        <div className="modal-overlay" onClick={() => setGuardModal(null)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>{guardModal === 'add' ? 'Add Guard User' : 'Edit Guard User'}</h2>
              <button className="modal-close" onClick={() => setGuardModal(null)}>×</button>
            </div>
            {guardError && <div className="alert alert-error">{guardError}</div>}
            <form onSubmit={handleGuardSave}>
              <div className="form-group">
                <label className="form-label">Email Address</label>
                <input
                  className="form-input"
                  type="email"
                  required
                  placeholder="guard@dtu.ac.in"
                  value={guardForm.email}
                  onChange={e => setGuardForm(f => ({ ...f, email: e.target.value }))}
                  disabled={guardModal === 'edit'}
                />
              </div>
              <div className="form-group">
                <label className="form-label">
                  {guardModal === 'add' ? 'Temporary Password' : 'New Password (leave blank to keep current)'}
                </label>
                <input
                  className="form-input"
                  type="password"
                  required={guardModal === 'add'}
                  placeholder="••••••••"
                  value={guardForm.password}
                  onChange={e => setGuardForm(f => ({ ...f, password: e.target.value }))}
                />
              </div>
              <div className="form-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setGuardModal(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={guardSaving}>
                  {guardSaving ? <span className="spinner" /> : (guardModal === 'add' ? 'Add Guard' : 'Save Changes')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Delete Guard Confirm ────────────────────────────────── */}
      {deleteGuardId && (
        <div className="modal-overlay" onClick={() => setDeleteGuardId(null)}>
          <div className="modal modal-sm" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Remove Guard</h2>
              <button className="modal-close" onClick={() => setDeleteGuardId(null)}>×</button>
            </div>
            <p className="modal-body-text">Remove this guard user? They will lose access to the system.</p>
            <div className="form-actions">
              <button className="btn btn-secondary" onClick={() => setDeleteGuardId(null)}>
                Cancel
              </button>
              <button className="btn btn-danger" onClick={handleDeleteGuard}>
                Remove
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}