import { useEffect, useState } from 'react';
import { Search, Filter, Download, Bell, Settings } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { getLogs, getActiveLogs } from '../api';
import './logs.css';

function fmt(seconds) {
  if (seconds == null) return '—';
  const h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60), s = seconds % 60;
  return h > 0 ? `${h}h ${m}m` : m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export default function Logs() {
  const navigate = useNavigate();
  const [tab, setTab] = useState('all'); // 'all' | 'active' | 'unauthorized'
  const [logs, setLogs] = useState([]);
  const [activeLogs, setActiveLogs] = useState([]);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all'); // 'all' | 'true' | 'false'
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const LIMIT = 20;

  async function loadAll() {
    try {
      const params = { page, limit: LIMIT };
      if (filter !== 'all') params.authorized = filter;
      const r = await getLogs(params);
      setLogs(r.data.data.logs);
      setTotal(r.data.data.total);
    } catch { }
  }

  async function loadActive() {
    try { const r = await getActiveLogs(); setActiveLogs(r.data.data.logs); } catch { }
  }

  useEffect(() => { loadAll(); loadActive(); }, [page, filter]);

  const displayed = tab === 'active' ? activeLogs
    : tab === 'unauthorized' ? logs.filter(l => !l.isAuthorized)
      : logs;

  const filtered = search
    ? displayed.filter(l => l.vehicleNo.includes(search.toUpperCase()) || l.camera?.cameraLocation?.toLowerCase().includes(search.toLowerCase()))
    : displayed;

  const pages = Math.ceil(total / LIMIT);

  // ---- Everything below is derived, read-only, presentation-only data.
  // It's computed from `logs` / `activeLogs`, already in state — no new
  // requests, hooks, or state variables are introduced.

  const unauthorizedOnPage = logs.filter(l => !l.isAuthorized).length;
  const completedLogs = logs.filter(l => l.exitTime && l.vehicleDuration != null);
  const avgDurationSeconds = completedLogs.length
    ? Math.round(completedLogs.reduce((sum, l) => sum + l.vehicleDuration, 0) / completedLogs.length)
    : null;

  // Hourly entry/exit counts for the movement chart, built from the
  // current page of logs (not a true rolling 24h window, since that data
  // isn't fetched by this component).
  const hourBuckets = Array.from({ length: 24 }, (_, h) => ({ h, entries: 0, exits: 0 }));
  logs.forEach(l => {
    if (l.entryTime) hourBuckets[new Date(l.entryTime).getHours()].entries += 1;
    if (l.exitTime) hourBuckets[new Date(l.exitTime).getHours()].exits += 1;
  });
  const maxCount = Math.max(1, ...hourBuckets.map(b => Math.max(b.entries, b.exits)));
  const chartW = 640, chartH = 160, padL = 32, padB = 20;
  const stepX = (chartW - padL) / (hourBuckets.length - 1);
  const toY = v => chartH - padB - (v / maxCount) * (chartH - padB - 10);
  const entryPoints = hourBuckets.map((b, i) => `${padL + i * stepX},${toY(b.entries)}`).join(' ');
  const exitPoints = hourBuckets.map((b, i) => `${padL + i * stepX},${toY(b.exits)}`).join(' ');

  // Gate activity breakdown, grouped from the current page of logs.
  const gateCounts = {};
  logs.forEach(l => {
    const gate = l.camera?.cameraLocation || 'Unknown Gate';
    gateCounts[gate] = (gateCounts[gate] || 0) + 1;
  });
  const gateTotal = logs.length || 1;
  const gateActivity = Object.entries(gateCounts)
    .map(([gate, count]) => ({ gate, count, pct: Math.round((count / gateTotal) * 100) }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 4);

  return (
    <div className="main">
      <div className="topbar">
          <div>
            <h2>Entry / Exit Logs</h2>
            <p>Monitoring campus accessibility and vehicle flow</p>
          </div>
          <div className="topbar-right">
            <div className="search-wrap">
              <Search size={16} />
              <input className="search-input" placeholder="Search plate number or location…"
                value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            {tab === 'all' && (
              <select className="form-select filter-select" value={filter} onChange={e => { setFilter(e.target.value); setPage(1); }}>
                <option value="all">All Vehicles</option>
                <option value="true">Authorized Only</option>
                <option value="false">Unauthorized Only</option>
              </select>
            )}
            <button className="btn btn-ghost"><Filter size={15} /><span>Filter</span></button>
            <button className="btn btn-primary-dark"><Download size={15} /><span>Export Report</span></button>
            <button className="icon-btn"><Bell size={17} /></button>
            <button className="icon-btn"><Settings size={17} /></button>
          </div>
        </div>

        <div className="stats-row">
          <div className="stat-card">
            <span className="stat-label">Total Movements</span>
            <span className="stat-value">{total}</span>
          </div>
          <div className="stat-card">
            <span className="stat-label">On Campus Now</span>
            <span className="stat-value stat-green">{activeLogs.length}</span>
          </div>
          <div className="stat-card">
            <span className="stat-label">Unauthorized (this page)</span>
            <span className="stat-value stat-red">{unauthorizedOnPage}</span>
          </div>
          <div className="stat-card">
            <span className="stat-label">Avg. Stay Duration</span>
            <span className="stat-value">{avgDurationSeconds != null ? fmt(avgDurationSeconds) : '—'}</span>
          </div>
        </div>

        <div className="panels-row">
          <div className="panel chart-panel">
            <div className="panel-header">
              <h3>Movement Volume <span className="panel-sub">(current page, by hour)</span></h3>
              <div className="legend">
                <span className="legend-item"><i className="dot dot-dark" />Entries</span>
                <span className="legend-item"><i className="dot dot-light" />Exits</span>
              </div>
            </div>
            {logs.length === 0 ? (
              <div className="chart-empty">No data yet</div>
            ) : (
              <svg viewBox={`0 0 ${chartW} ${chartH}`} className="chart-svg" preserveAspectRatio="none">
                {[0, 6, 12, 18, 23].map(h => (
                  <text key={h} x={padL + h * stepX} y={chartH - 4} className="chart-axis-label">
                    {String(h).padStart(2, '0')}:00
                  </text>
                ))}
                <polyline points={exitPoints} className="chart-line chart-line-light" />
                <polyline points={entryPoints} className="chart-line chart-line-dark" />
              </svg>
            )}
          </div>

          <div className="panel gate-panel">
            <h3>Gate Activity</h3>
            {gateActivity.length === 0 ? (
              <div className="chart-empty">No data yet</div>
            ) : (
              <div className="gate-list">
                {gateActivity.map(g => (
                  <div key={g.gate} className="gate-row">
                    <div className="gate-row-top">
                      <span className="gate-name">{g.gate}</span>
                      <span className="gate-pct">{g.pct}%</span>
                    </div>
                    <div className="gate-bar-track">
                      <div className="gate-bar-fill" style={{ '--pct': `${g.pct}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="tabs">
          {[
            { key: 'all', label: `All Logs (${total})` },
            { key: 'active', label: `On Campus (${activeLogs.length})` },
            { key: 'unauthorized', label: 'Unauthorized' },
          ].map(t => (
            <button key={t.key} className={`tab ${tab === t.key ? 'active' : ''}`} onClick={() => setTab(t.key)}>
              {t.label}
            </button>
          ))}
        </div>

        <div className="card">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Vehicle No.</th>
                  <th>Status</th>
                  <th>Camera / Gate</th>
                  <th>Entry Time</th>
                  <th>Exit Time</th>
                  <th>Duration</th>
                  <th>Event</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr><td colSpan={7}><div className="empty"><p>No logs found</p></div></td></tr>
                ) : filtered.map(l => (
                  <tr
                    key={l.id}
                    onClick={() => navigate(`/live-map?entryId=${l.id}`)}
                    className="clickable-row"
                    title="Click to view path on map"
                  >
                    <td><span className="plate">{l.vehicleNo}</span></td>
                    <td>
                      <span className={`badge ${l.isAuthorized ? 'green' : 'red'}`}>
                        {l.isAuthorized ? 'Authorized' : 'Unauthorized'}
                      </span>
                    </td>
                    <td>
                      <div className="cell-bold">{l.camera?.cameraLocation || '—'}</div>
                      <div className="cell-sub">{l.camera?.cameraType}</div>
                    </td>
                    <td className="cell-sm">{new Date(l.entryTime).toLocaleString('en-IN')}</td>
                    <td className={`cell-sm ${!l.exitTime ? 'cell-muted' : ''}`}>
                      {l.exitTime ? new Date(l.exitTime).toLocaleString('en-IN') : 'Still Inside'}
                    </td>
                    <td className="cell-sm">{fmt(l.vehicleDuration)}</td>
                    <td>
                      <span className={`badge ${l.exitTime ? 'gray' : 'amber'}`}>
                        {l.exitTime ? 'Exited' : 'Entry'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {tab === 'all' && pages > 1 && (
            <div className="pagination">
              {Array.from({ length: pages }, (_, i) => (
                <button key={i} className={`btn ${page === i + 1 ? 'btn-primary' : 'btn-secondary'} btn-icon`}
                  onClick={() => setPage(i + 1)}>{i + 1}</button>
              ))}
            </div>
          )}
        </div>
    </div>
  );
}
