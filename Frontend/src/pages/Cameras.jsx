import { useEffect, useRef, useState } from 'react';
import { Plus, MapPin, Pencil, Trash2, Upload, Download, FileText, CheckCircle, AlertCircle, XCircle, Video, Radio, TriangleAlert, TrendingUp, Expand, History, Search, SlidersHorizontal, Map as MapIcon, ChevronLeft, ChevronRight } from 'lucide-react';
import { getCameras, createCamera, updateCamera, deleteCamera, bulkImportCameras } from '../api';
import './Cameras.css';

const EMPTY = { lat: '', long: '', cameraType: 'ENTRY', cameraLocation: '' };
const TYPES = ['ENTRY', 'EXIT', 'INTERIOR'];
const TYPE_COLORS = { ENTRY: 'green', EXIT: 'red', INTERIOR: 'blue' };

const CAMERA_CSV_TEMPLATE =
  'lat,long,cameraType,cameraLocation\n' +
  '28.7507,77.1152,ENTRY,Main Gate\n' +
  '28.7512,77.1160,EXIT,Gate 2 — North Campus\n';

// ── Static placeholders copied from the Stitch design ──────────────
// None of these are backed by real API fields yet (no uptime feed, no
// fault feed, no camera health/status, no geo-map service). They're
// hardcoded so the dashboard matches the mock; swap for real data once
// those endpoints exist.
const STAT_ACTIVE_STREAM = 40;
const STAT_ACTIVE_STREAM_UPTIME = '95.2%';
const STAT_TOTAL_TREND = '+4';
const STAT_SYSTEM_FAULTS = '02';

const UPTIME_CHART_POINTS = [
  { x: 40, y: 40, label: '00:00' },
  { x: 130, y: 42, label: '03:00' },
  { x: 220, y: 38, label: '06:00' },
  { x: 310, y: 41, label: '09:00' },
  { x: 400, y: 39, label: '12:00' },
  { x: 490, y: 43, label: '15:00' },
  { x: 580, y: 37, label: '18:00' },
  { x: 670, y: 40, label: '21:00' },
  { x: 760, y: 41, label: '24:00' },
];

const MAP_PINS = [
  { status: 'active' },
  { status: 'active' },
  { status: 'faulty' },
  { status: 'active' },
  { status: 'active' },
];

const STATUS_CYCLE = ['ONLINE', 'OFFLINE', 'ONLINE', 'ONLINE'];
function statusFor(index) {
  return STATUS_CYCLE[index % STATUS_CYCLE.length];
}

export default function Cameras() {
  const [cameras, setCameras] = useState([]);
  const [modal, setModal] = useState(null); // null | 'add' | 'edit' | 'csv'
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [deleteId, setDeleteId] = useState(null);

  // — CSV import state —
  const [csvFile, setCsvFile] = useState(null);
  const [csvDragging, setCsvDragging] = useState(false);
  const [csvUploading, setCsvUploading] = useState(false);
  const [csvResult, setCsvResult] = useState(null);
  const fileInputRef = useRef(null);

  async function load() { try { const r = await getCameras(); setCameras(r.data.data); } catch { } }
  useEffect(() => { load(); }, []);

  function openAdd() { setForm(EMPTY); setError(''); setModal('add'); }
  function openEdit(c) { setForm({ ...c }); setError(''); setModal('edit'); }
  function openCsv() { setCsvFile(null); setCsvResult(null); setError(''); setModal('csv'); }

  async function handleSave(e) {
    e.preventDefault(); setSaving(true); setError('');
    try {
      if (modal === 'add') await createCamera(form);
      else await updateCamera(form.id, form);
      setModal(null); load();
    } catch (err) { setError(err.response?.data?.message || 'Failed to save'); }
    finally { setSaving(false); }
  }

  async function handleDelete() {
    try { await deleteCamera(deleteId); setDeleteId(null); load(); } catch { }
  }

  // — CSV drag-and-drop —
  function onDragOver(e) { e.preventDefault(); setCsvDragging(true); }
  function onDragLeave() { setCsvDragging(false); }
  function onDrop(e) {
    e.preventDefault(); setCsvDragging(false);
    const f = e.dataTransfer.files[0];
    if (f) pickFile(f);
  }
  function pickFile(f) {
    if (!f.name.endsWith('.csv')) { setError('Please select a .csv file'); return; }
    setError(''); setCsvFile(f); setCsvResult(null);
  }

  function downloadTemplate() {
    const blob = new Blob([CAMERA_CSV_TEMPLATE], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'cameras_template.csv'; a.click();
    URL.revokeObjectURL(url);
  }

  async function handleCsvUpload() {
    if (!csvFile) { setError('Please select a CSV file first'); return; }
    setCsvUploading(true); setError(''); setCsvResult(null);
    try {
      const res = await bulkImportCameras(csvFile);
      setCsvResult(res.data.data);
      load();
    } catch (err) {
      setError(err.response?.data?.message || 'Upload failed');
    } finally { setCsvUploading(false); }
  }

  const chartPath = 'M ' + UPTIME_CHART_POINTS.map(p => `${p.x} ${p.y}`).join(' L ');

  return (
    <div className="main cameras-page">
      <div className="topbar">
        <div>
          <h2>Campus Cameras</h2>
          <p>Manage and monitor CCTV infrastructure across DTU campus.</p>
        </div>
        <div className="topbar-actions">
          <button className="btn btn-secondary" onClick={openCsv}><Upload size={16} /> Import CSV</button>
          <button className="btn btn-primary" onClick={openAdd}><Plus size={16} /> Add Camera</button>
        </div>
      </div>

      {/* ── Stat cards (placeholders where noted) ─────────────────── */}
      <div className="cam-stat-cards">
        <div className="cam-stat-card cam-accent-blue">
          <div className="cam-stat-top">
            <span className="cam-stat-label">Total Cameras</span>
            <div className="cam-stat-icon cam-icon-blue"><Video size={18} /></div>
          </div>
          <div className="cam-stat-bottom">
            <span className="cam-stat-value">{cameras.length}</span>
            <span className="cam-trend-up"><TrendingUp size={13} /> {STAT_TOTAL_TREND}</span>
          </div>
        </div>

        <div className="cam-stat-card cam-accent-green">
          <div className="cam-stat-top">
            <span className="cam-stat-label">Active Stream</span>
            <div className="cam-stat-icon cam-icon-green-flat"><Radio size={18} /></div>
          </div>
          <div className="cam-stat-bottom">
            <span className="cam-stat-value">{STAT_ACTIVE_STREAM}</span>
            <span className="cam-pill cam-pill-green">{STAT_ACTIVE_STREAM_UPTIME} UPTIME</span>
          </div>
        </div>

        <div className="cam-stat-card cam-accent-red">
          <div className="cam-stat-top">
            <span className="cam-stat-label">System Faults</span>
            <div className="cam-stat-icon cam-icon-red"><TriangleAlert size={18} /></div>
          </div>
          <div className="cam-stat-bottom">
            <span className="cam-stat-value">{STAT_SYSTEM_FAULTS}</span>
            <span className="cam-pill cam-pill-red">ATTENTION REQ.</span>
          </div>
        </div>
      </div>

      {/* ── Uptime chart + Live map (static, placeholder) ─────────── */}
      <div className="cam-panels">
        <div className="cam-panel cam-panel-chart">
          <div className="cam-panel-header">
            <h3>System Uptime (Last 24h)</h3>
            <span className="cam-pill cam-pill-neutral">Real-time</span>
          </div>
          <svg className="cam-chart-svg" viewBox="0 0 800 260" preserveAspectRatio="none">
            {[40, 90, 140, 190, 240].map(y => (
              <line key={y} x1="30" y1={y} x2="790" y2={y} className="cam-chart-gridline" />
            ))}
            <path d={chartPath} className="cam-chart-line" fill="none" />
            {UPTIME_CHART_POINTS.map((p, i) => (
              <circle key={i} cx={p.x} cy={p.y} r="3.5" className="cam-chart-dot" />
            ))}
            <circle cx="490" cy="43" r="7" className="cam-chart-dot-highlight" />
            <text x="490" y="24" textAnchor="middle" className="cam-chart-tooltip">99.99% Actual</text>
          </svg>
          <div className="cam-chart-axis">
            {UPTIME_CHART_POINTS.map(p => <span key={p.label}>{p.label}</span>)}
          </div>
        </div>

        <div className="cam-panel cam-panel-map">
          <div className="cam-panel-header">
            <h3>Live Camera Locations</h3>
            <Expand size={16} className="cam-panel-expand" />
          </div>
          <div className="cam-map-canvas">
            {MAP_PINS.map((pin, i) => (
              <MapPin key={i} size={22}
                className={`cam-map-pin cam-pin-pos-${i} ${pin.status === 'faulty' ? 'cam-pin-faulty' : 'cam-pin-active'}`} />
            ))}
          </div>
          <button type="button" className="btn btn-primary cam-map-btn"><MapIcon size={15} /> Show camera location on map</button>
          <div className="cam-map-legend">
            <span><i className="cam-legend-dot cam-legend-green" />{STAT_ACTIVE_STREAM} Active</span>
            <span><i className="cam-legend-dot cam-legend-red" />{STAT_SYSTEM_FAULTS.replace(/^0/, '')} Faulty</span>
          </div>
        </div>
      </div>

      {/* ── Inventory table ────────────────────────────────────────── */}
      <div className="card">
        <div className="toolbar">
          <h3 className="cam-inventory-title">Infrastructure Inventory</h3>
          <div className="cam-toolbar-actions">
            <div className="search-wrap">
              <Search size={17} className="search-icon" />
              <input className="search-input" placeholder="Search cameras…" />
            </div>
            <button type="button" className="btn btn-secondary btn-icon" title="Filter"><SlidersHorizontal size={15} /></button>
          </div>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Location</th><th>Type</th><th>Status</th><th>Camera ID</th><th>Last Maintenance</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {cameras.length === 0 ? (
                <tr><td colSpan={6}><div className="empty"><MapPin /><p>No cameras registered yet</p></div></td></tr>
              ) : cameras.map((c, i) => (
                <tr key={c.id}>
                  <td>
                    <div className="cam-location-cell">
                      <span className="cam-location-icon"><MapPin size={15} /></span>
                      <span className="cell-bold">{c.cameraLocation}</span>
                    </div>
                  </td>
                  <td><span className={`badge ${TYPE_COLORS[c.cameraType] || 'gray'}`}>{c.cameraType}</span></td>
                  <td>
                    <span className={`cam-status-badge ${statusFor(i) === 'ONLINE' ? 'cam-status-online' : 'cam-status-offline'}`}>
                      {statusFor(i)}
                    </span>
                  </td>
                  <td className="cell-mono-sm">{c.id.slice(0, 8)}…</td>
                  <td className="cell-sm">{new Date(c.createdAt).toLocaleDateString('en-IN')}</td>
                  <td>
                    <div className="actions-row">
                      <button className="btn btn-secondary btn-icon" title="History"><History size={14} /></button>
                      <button className="btn btn-secondary btn-icon" onClick={() => openEdit(c)}><Pencil size={14} /></button>
                      <button className="btn btn-danger btn-icon" onClick={() => setDeleteId(c.id)}><Trash2 size={14} /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="cam-table-footer">
          <span>Showing {cameras.length} camera{cameras.length === 1 ? '' : 's'}</span>
          <div className="cam-footer-nav">
            <button type="button" className="btn btn-secondary btn-icon" title="Previous"><ChevronLeft size={15} /></button>
            <span className="cam-footer-page">Page 1</span>
            <button type="button" className="btn btn-secondary btn-icon" title="Next"><ChevronRight size={15} /></button>
          </div>
        </div>
      </div>

      {/* ── Add / Edit Modal ──────────────────────────────────────── */}
      {(modal === 'add' || modal === 'edit') && (
        <div className="modal-overlay" onClick={() => setModal(null)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>{modal === 'add' ? 'Register Camera' : 'Edit Camera'}</h2>
              <button className="modal-close" onClick={() => setModal(null)}>×</button>
            </div>
            {error && <div className="alert alert-error">{error}</div>}
            <form onSubmit={handleSave}>
              <div className="form-group">
                <label className="form-label">Camera Location</label>
                <input className="form-input" required placeholder="e.g. Main Gate, Gate 2 — North Campus"
                  value={form.cameraLocation} onChange={e => setForm(f => ({ ...f, cameraLocation: e.target.value }))} />
              </div>
              <div className="form-group">
                <label className="form-label">Camera Type</label>
                <select className="form-select" value={form.cameraType} onChange={e => setForm(f => ({ ...f, cameraType: e.target.value }))}>
                  {TYPES.map(t => <option key={t}>{t}</option>)}
                </select>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Latitude</label>
                  <input className="form-input" type="number" step="any" required placeholder="28.7507"
                    value={form.lat} onChange={e => setForm(f => ({ ...f, lat: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label className="form-label">Longitude</label>
                  <input className="form-input" type="number" step="any" required placeholder="77.1152"
                    value={form.long} onChange={e => setForm(f => ({ ...f, long: e.target.value }))} />
                </div>
              </div>
              <div className="form-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? <span className="spinner" /> : (modal === 'add' ? 'Register' : 'Save Changes')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── CSV Import Modal ──────────────────────────────────────── */}
      {modal === 'csv' && (
        <div className="modal-overlay" onClick={() => setModal(null)}>
          <div className="modal modal-lg" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Import Cameras from CSV</h2>
              <button className="modal-close" onClick={() => setModal(null)}>×</button>
            </div>

            {!csvResult ? (
              <>
                <div className="csv-hint">
                  <FileText size={14} />
                  <span>Required columns: <code>lat, long, cameraType, cameraLocation</code></span>
                  <button className="btn-link" onClick={downloadTemplate}><Download size={13} /> Download template</button>
                </div>

                {error && <div className="alert alert-error">{error}</div>}

                <div
                  className={`csv-drop-zone ${csvDragging ? 'dragging' : ''} ${csvFile ? 'has-file' : ''}`}
                  onDragOver={onDragOver}
                  onDragLeave={onDragLeave}
                  onDrop={onDrop}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <input ref={fileInputRef} type="file" accept=".csv" style={{ display: 'none' }}
                    onChange={e => { if (e.target.files[0]) pickFile(e.target.files[0]); }} />
                  {csvFile ? (
                    <div className="csv-file-chosen">
                      <FileText size={24} />
                      <span className="csv-filename">{csvFile.name}</span>
                      <span className="csv-filesize">({(csvFile.size / 1024).toFixed(1)} KB)</span>
                    </div>
                  ) : (
                    <div className="csv-placeholder">
                      <Upload size={28} />
                      <p>Drag &amp; drop your CSV here, or <span className="csv-browse">browse</span></p>
                      <p className="csv-hint-small">Only .csv files · Max 5 MB</p>
                    </div>
                  )}
                </div>

                <div className="form-actions">
                  <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>Cancel</button>
                  <button className="btn btn-primary" onClick={handleCsvUpload} disabled={!csvFile || csvUploading}>
                    {csvUploading ? <><span className="spinner" /> Uploading…</> : <><Upload size={15} /> Upload &amp; Import</>}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="csv-result-summary">
                  <div className="csv-stat green"><CheckCircle size={18} /><span><strong>{csvResult.inserted}</strong> inserted</span></div>
                  <div className="csv-stat amber"><AlertCircle size={18} /><span><strong>{csvResult.skipped}</strong> skipped</span></div>
                  <div className="csv-stat red"><XCircle size={18} /><span><strong>{csvResult.errors.length}</strong> errors</span></div>
                </div>

                {csvResult.errors.length > 0 && (
                  <div className="csv-errors-wrap">
                    <p className="csv-errors-title">Row-level errors:</p>
                    <div className="table-wrap csv-error-table">
                      <table>
                        <thead><tr><th>Row</th><th>Reason</th></tr></thead>
                        <tbody>
                          {csvResult.errors.map((e, i) => (
                            <tr key={i}><td className="cell-sm">#{e.row}</td><td>{e.reason}</td></tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                <div className="form-actions">
                  <button className="btn btn-secondary" onClick={openCsv}>Import Another File</button>
                  <button className="btn btn-primary" onClick={() => setModal(null)}>Done</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ── Delete confirm ────────────────────────────────────────── */}
      {deleteId && (
        <div className="modal-overlay" onClick={() => setDeleteId(null)}>
          <div className="modal modal-sm" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Remove Camera</h2>
              <button className="modal-close" onClick={() => setDeleteId(null)}>×</button>
            </div>
            <p className="modal-body-text">Remove this camera from the campus network?</p>
            <div className="form-actions">
              <button className="btn btn-secondary" onClick={() => setDeleteId(null)}>Cancel</button>
              <button className="btn btn-danger" onClick={handleDelete}>Remove</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
