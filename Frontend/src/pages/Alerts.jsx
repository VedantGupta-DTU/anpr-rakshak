import { useEffect, useState, useRef } from 'react';
import {
  Search, Bell, BellOff, CheckCircle, AlertTriangle,
  Filter, Clock, ShieldAlert, ChevronLeft, ChevronRight,
} from 'lucide-react';
import { getAlerts, resolveAlert, acknowledgeAlert } from '../api';
import './alert.css';

const TYPE_COLORS = {
  ORPHAN_SIGHTING:            'amber',
  CONCURRENT_ENTRY_OVERWRITE: 'amber',
  EXIT_WITHOUT_ENTRY:         'red',
  OVERSTAY:                   'red',
  ACTIVE_OVERSTAY_ALARM:      'red',
};

const STATUS_COLORS = {
  OPEN:         'red',
  ACKNOWLEDGED: 'amber',
  RESOLVED:     'green',
};

const SEVERITY_LABELS = {
  red:   'CRITICAL',
  amber: 'WARNING',
  gray:  'NOTICE',
};

function fmtType(t) {
  return t?.replace(/_/g, ' ') ?? '—';
}

function severityFor(alertType) {
  return SEVERITY_LABELS[TYPE_COLORS[alertType] ?? 'gray'];
}

// Relative "time elapsed" label, e.g. "12m ago", "3h ago", "2d ago"
function timeElapsed(dateStr) {
  if (!dateStr) return '—';
  const diffMs = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

// Average time a currently-open alert has been sitting open, derived from the
// alerts already loaded on this page (no separate aggregate endpoint exists).
function avgOpenDuration(list) {
  const open = list.filter(a => a.status === 'OPEN');
  if (!open.length) return '—';
  const avgMs = open.reduce((sum, a) => sum + (Date.now() - new Date(a.createdAt).getTime()), 0) / open.length;
  const mins = Math.round(avgMs / 60000);
  if (mins < 60) return `${mins}m`;
  return `${(mins / 60).toFixed(1)}h`;
}

// Breakdown of alert types among currently loaded alerts, for the donut chart.
function typeBreakdown(list) {
  const counts = {};
  list.forEach(a => {
    const label = fmtType(a.alertType) || 'Unknown';
    counts[label] = (counts[label] || 0) + 1;
  });
  const total = list.length || 1;
  return Object.entries(counts)
    .map(([label, count]) => ({ label, count, pct: Math.round((count / total) * 100) }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 4);
}

// Count of alerts created on each of the last 7 days, from currently loaded alerts.
function last7DaysActivity(list) {
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    d.setHours(0, 0, 0, 0);
    return d;
  });
  return days.map(dayStart => {
    const dayEnd = new Date(dayStart);
    dayEnd.setDate(dayEnd.getDate() + 1);
    const count = list.filter(a => {
      const t = new Date(a.createdAt).getTime();
      return t >= dayStart.getTime() && t < dayEnd.getTime();
    }).length;
    return { label: dayStart.toLocaleDateString('en-IN', { weekday: 'short' }), count };
  });
}

const DONUT_COLORS = ['#2f5fde', '#dc2626', '#b45309', '#6b7280'];

export default function Alerts() {
  const [alerts, setAlerts]     = useState([]);
  const [total, setTotal]       = useState(0);
  const [page, setPage]         = useState(1);
  const [filter, setFilter]     = useState('all');   // 'all' | 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED'
  const [search, setSearch]     = useState('');
  const [liveCount, setLiveCount] = useState(0);
  const eventSourceRef          = useRef(null);
  const LIMIT = 20;

  async function load() {
    try {
      const params = { page, limit: LIMIT };
      if (filter !== 'all') params.status = filter;
      const r = await getAlerts(params);
      setAlerts(r.data.data.alerts ?? []);
      setTotal(r.data.data.total ?? 0);
    } catch { }
  }

  // SSE — updates the table when a new alert fires (toast is handled globally in AlertToast)
  useEffect(() => {
    const es = new EventSource('/api/v1/alerts/stream');
    es.onmessage = (e) => {
      const data = JSON.parse(e.data);
      if (data.type === 'CONNECTED') return;
      setLiveCount(c => c + 1);
      load();
    };
    es.onerror = () => es.close();
    return () => es.close();
  }, []);

  useEffect(() => { setLiveCount(0); load(); }, [page, filter]);

  const filtered = search
    ? alerts.filter(a =>
        a.rawPlate?.toLowerCase().includes(search.toLowerCase()) ||
        a.alertType?.toLowerCase().includes(search.toLowerCase())
      )
    : alerts;

  const pages = Math.ceil(total / LIMIT);

  async function handleAck(id) {
    try { await acknowledgeAlert(id); load(); } catch { }
  }

  async function handleResolve(id) {
    try { await resolveAlert(id); load(); } catch { }
  }

  const openCount         = alerts.filter(a => a.status === 'OPEN').length;
  const highPriorityCount = alerts.filter(a => a.status === 'OPEN' && TYPE_COLORS[a.alertType] === 'red').length;
  const activity           = last7DaysActivity(alerts);
  const maxActivity        = Math.max(1, ...activity.map(d => d.count));
  const breakdown           = typeBreakdown(alerts);

  // Donut chart geometry
  const R = 46, C = 2 * Math.PI * R;
  let dashOffset = 0;

  return (
    <div className="main alerts-page">
      {/* ---------- Page header ---------- */}
      <div className="alerts-pageheader">
        <div>
          <h2 className="alerts-title">
            Alerts &amp; Anomalies
            {liveCount > 0 && (
              <span className="alerts-live-badge">
                <span className="alerts-live-dot" />
                {liveCount} Live
              </span>
            )}
          </h2>
          <p className="alerts-subtitle">Real-time surveillance monitoring dashboard</p>
        </div>
      </div>

      {/* ---------- Stat cards ---------- */}
      <div className="alerts-stats-grid">
        <div className="alerts-stat-card">
          <div className="alerts-stat-top">
            <span className="alerts-stat-label">ACTIVE ALERTS</span>
            <AlertTriangle size={16} className="alerts-stat-icon alerts-stat-icon-red" />
          </div>
          <div className="alerts-stat-value">{openCount}</div>
          <div className="alerts-stat-sub">of {alerts.length} loaded on this page</div>
        </div>

        <div className="alerts-stat-card">
          <div className="alerts-stat-top">
            <span className="alerts-stat-label">AVG TIME OPEN</span>
            <Clock size={16} className="alerts-stat-icon alerts-stat-icon-blue" />
          </div>
          <div className="alerts-stat-value">{avgOpenDuration(alerts)}</div>
          <div className="alerts-stat-sub">across currently open alerts</div>
        </div>

        <div className="alerts-stat-card">
          <div className="alerts-stat-top">
            <span className="alerts-stat-label">HIGH PRIORITY</span>
            <ShieldAlert size={16} className="alerts-stat-icon alerts-stat-icon-red" />
          </div>
          <div className="alerts-stat-value">{highPriorityCount}</div>
          <div className="alerts-stat-sub">Immediate dispatch</div>
        </div>
      </div>

      {/* ---------- Charts ---------- */}
      <div className="alerts-charts-grid">
        <div className="alerts-chart-card">
          <div className="alerts-chart-header">
            <h3>Alert Activity</h3>
            <span className="alerts-chart-legend"><span className="alerts-dot-red" /> Last 7 days</span>
          </div>
          <div className="alerts-bar-chart">
            {activity.map((d, i) => (
              <div className="alerts-bar-col" key={i}>
                <div
                  className="alerts-bar"
                  style={{ height: `${Math.max(6, (d.count / maxActivity) * 100)}%` }}
                  title={`${d.count} alerts`}
                />
                <span className="alerts-bar-label">{d.label}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="alerts-chart-card alerts-chart-card-sm">
          <h3>Alert Types</h3>
          {breakdown.length === 0 ? (
            <p className="alerts-chart-empty">No data yet</p>
          ) : (
            <div className="alerts-donut-row">
              <svg viewBox="0 0 120 120" className="alerts-donut">
                <circle cx="60" cy="60" r={R} fill="none" stroke="#eef0f4" strokeWidth="14" />
                {breakdown.map((d, i) => {
                  const len = (d.pct / 100) * C;
                  const circle = (
                    <circle
                      key={d.label}
                      cx="60" cy="60" r={R} fill="none"
                      stroke={DONUT_COLORS[i % DONUT_COLORS.length]}
                      strokeWidth="14"
                      strokeDasharray={`${len} ${C - len}`}
                      strokeDashoffset={-dashOffset}
                      transform="rotate(-90 60 60)"
                    />
                  );
                  dashOffset += len;
                  return circle;
                })}
              </svg>
              <ul className="alerts-donut-legend">
                {breakdown.map((d, i) => (
                  <li key={d.label}>
                    <span className="alerts-legend-swatch" style={{ background: DONUT_COLORS[i % DONUT_COLORS.length] }} />
                    <span className="alerts-legend-label">{d.label}</span>
                    <span className="alerts-legend-pct">{d.pct}%</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>

      {/* ---------- Live Alert Feed ---------- */}
      <div className="alerts-card">
        <div className="alerts-feed-header">
          <h3>
            Live Alert Feed
            <span className="alerts-live-pill"><span className="alerts-live-dot" /> LIVE</span>
          </h3>

          <div className="alerts-tabs">
            {[
              { key: 'all',          label: `All (${total})` },
              { key: 'OPEN',         label: 'Open' },
              { key: 'ACKNOWLEDGED', label: 'Acknowledged' },
              { key: 'RESOLVED',     label: 'Resolved' },
            ].map(t => (
              <button
                key={t.key}
                className={`alerts-tab ${filter === t.key ? 'active' : ''}`}
                onClick={() => { setFilter(t.key); setPage(1); }}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="alerts-toolbar">
          <div className="alerts-search-wrap">
            <Search size={16} className="alerts-search-icon" />
            <input
              className="alerts-search-input"
              placeholder="Search plate or alert type…"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>
          <button className="alerts-filter-btn" title="Filter" type="button">
            <Filter size={16} />
          </button>
        </div>

        <div className="alerts-table-wrap">
          <table className="alerts-table">
            <thead>
              <tr>
                <th>Severity</th>
                <th>Alert Type</th>
                <th>Location</th>
                <th>Time Elapsed</th>
                <th>Description</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6}>
                    <div className="alerts-empty">
                      <AlertTriangle size={22} />
                      <p>No alerts found</p>
                    </div>
                  </td>
                </tr>
              ) : filtered.map(a => (
                <tr key={a.id} className={`alerts-row alerts-row-${STATUS_COLORS[a.status] ?? 'gray'}`}>
                  <td>
                    <span className={`alerts-badge alerts-badge-${TYPE_COLORS[a.alertType] ?? 'gray'}`}>
                      {severityFor(a.alertType)}
                    </span>
                  </td>
                  <td>
                    <div className="alerts-type-cell">
                      <span className="alerts-type-name">{fmtType(a.alertType)}</span>
                      {a.rawPlate && <span className="alerts-plate">{a.rawPlate}</span>}
                    </div>
                  </td>
                  <td className="alerts-cell-sm">{a.camera?.cameraLocation ?? '—'}</td>
                  <td className="alerts-cell-sm">{timeElapsed(a.createdAt)}</td>
                  <td className="alerts-cell-sm alerts-cell-desc">{a.description}</td>
                  <td>
                    <div className="alerts-actions">
                      {a.status === 'OPEN' && (
                        <button className="alerts-link alerts-link-verify" onClick={() => handleAck(a.id)}>
                          Verify
                        </button>
                      )}
                      {a.status !== 'RESOLVED' && (
                        <button className="alerts-link alerts-link-dismiss" onClick={() => handleResolve(a.id)}>
                          Dismiss
                        </button>
                      )}
                      {a.status === 'RESOLVED' && (
                        <span className="alerts-done">
                          <BellOff size={12} /> Done
                        </span>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="alerts-footer">
          <span className="alerts-footer-count">{total} alerts</span>
          <div className="alerts-pager">
            <button
              className="alerts-pager-btn"
              disabled={page <= 1}
              onClick={() => setPage(p => Math.max(1, p - 1))}
            >
              <ChevronLeft size={14} /> Prev
            </button>
            <span className="alerts-pager-status">Page {page} of {pages || 1}</span>
            <button
              className="alerts-pager-btn"
              disabled={page >= pages}
              onClick={() => setPage(p => Math.min(pages, p + 1))}
            >
              Next <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
