/**
 * ManualEntry.jsx — Guard Gate Management Page
 *
 * Uses the same design system classes as every other page in the app:
 * .main, .topbar, .card, .form-group, .form-input, .badge, .plate etc.
 */

import { useState, useEffect, useCallback } from 'react';
import { getCameras } from '../../api/camera.service';
import { manualEntry } from '../../api/scan.service';
import {
    ClipboardPen, Car, Camera, ArrowRightLeft,
    Clock, CheckCircle2, XCircle, RefreshCw, Shield
} from 'lucide-react';

// ─────────────────────────────────────────────────────────────────────────────

function formatTime(date) {
    if (!date) return '—';
    return new Date(date).toLocaleTimeString('en-IN', {
        hour: '2-digit', minute: '2-digit', second: '2-digit'
    });
}

// ─────────────────────────────────────────────────────────────────────────────

export default function ManualEntry() {
    // ── Cameras ──────────────────────────────────────────────────────────────
    const [cameras, setCameras]           = useState([]);
    const [cameraLoading, setCameraLoading] = useState(true);

    // ── Form ─────────────────────────────────────────────────────────────────
    const [vehicleNo, setVehicleNo] = useState('');
    const [cameraId, setCameraId]   = useState('');
    const [logType, setLogType]     = useState('ENTRY');
    const [submitting, setSubmitting] = useState(false);

    // ── Feedback ─────────────────────────────────────────────────────────────
    const [result, setResult]   = useState(null);   // { ok, message, log? }
    const [history, setHistory] = useState([]);

    // ── Load cameras ─────────────────────────────────────────────────────────
    useEffect(() => {
        getCameras()
            .then(res => {
                const all = res.data?.data ?? [];
                // Gate cameras first
                const sorted = [...all].sort((a, b) => {
                    const gateTypes = ['ENTRY', 'EXIT'];
                    const aG = gateTypes.includes(a.cameraType);
                    const bG = gateTypes.includes(b.cameraType);
                    if (aG && !bG) return -1;
                    if (!aG && bG) return 1;
                    return 0;
                });
                setCameras(sorted);
                const firstEntry = sorted.find(c => c.cameraType === 'ENTRY');
                if (firstEntry) setCameraId(firstEntry.id);
            })
            .catch(() => setCameras([]))
            .finally(() => setCameraLoading(false));
    }, []);

    // ── Submit ────────────────────────────────────────────────────────────────
    const handleSubmit = useCallback(async (e) => {
        e.preventDefault();
        if (!vehicleNo.trim() || !cameraId) return;
        setSubmitting(true);
        setResult(null);
        try {
            const res = await manualEntry({
                vehicle_no: vehicleNo.trim(),
                camera_id:  cameraId,
                log_type:   logType,
            });
            const log = res.data?.data?.log;
            const msg = res.data?.message ?? 'Recorded successfully';
            setResult({ ok: true, message: msg, log });
            setHistory(prev => [
                { ok: true, message: msg, log, submittedAt: new Date() },
                ...prev.slice(0, 9),
            ]);
            setVehicleNo('');
        } catch (err) {
            const msg = err.response?.data?.message ?? 'Failed to record. Please try again.';
            setResult({ ok: false, message: msg });
        } finally {
            setSubmitting(false);
        }
    }, [vehicleNo, cameraId, logType]);

    // ─────────────────────────────────────────────────────────────────────────

    return (
        <div className="main">

            {/* ── Topbar ─────────────────────────────────────────────────── */}
            <div className="topbar">
                <div>
                    <h2>
                        <ClipboardPen
                            size={20}
                            style={{ verticalAlign: 'middle', marginRight: 8, color: 'var(--amber)' }}
                        />
                        Manual Gate Entry
                    </h2>
                    <p>Record a vehicle entry or exit at the campus gate</p>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="badge amber">
                        <Shield size={11} />
                        Gate Guard
                    </span>
                    <img src="/dtu-logo.png" alt="DTU" className="topbar-logo" />
                </div>
            </div>

            {/* ── Body — two-column on wide screens ─────────────────────── */}
            <div className="guard-grid" style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(0, 480px) 1fr',
                gap: 20,
                alignItems: 'flex-start',
            }}>

                {/* ── Entry Form ─────────────────────────────────────────── */}
                <div className="card">
                    <div className="card-header-row">
                        <h3>Log Vehicle</h3>
                        {/* ENTRY / EXIT toggle */}
                        <div style={{ display: 'flex', gap: 6 }}>
                            {['ENTRY', 'EXIT'].map(type => (
                                <button
                                    key={type}
                                    type="button"
                                    onClick={() => setLogType(type)}
                                    className="btn"
                                    style={{
                                        padding: '6px 16px',
                                        fontSize: 13,
                                        fontWeight: 700,
                                        border: '1.5px solid',
                                        borderColor: logType === type
                                            ? (type === 'ENTRY' ? 'var(--green)' : 'var(--amber)')
                                            : 'var(--border)',
                                        background: logType === type
                                            ? (type === 'ENTRY' ? 'var(--green-lt)' : 'var(--amber-lt)')
                                            : '#fff',
                                        color: logType === type
                                            ? (type === 'ENTRY' ? 'var(--green)' : 'var(--amber)')
                                            : 'var(--muted)',
                                        borderRadius: 8,
                                        transition: 'all .15s',
                                    }}
                                >
                                    {type === 'ENTRY' ? '↓ Entry' : '↑ Exit'}
                                </button>
                            ))}
                        </div>
                    </div>

                    <form onSubmit={handleSubmit}>

                        {/* Vehicle Number */}
                        <div className="form-group">
                            <label className="form-label" htmlFor="vehicle-no">
                                <Car size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                                Vehicle Number
                            </label>
                            <input
                                id="vehicle-no"
                                className="form-input"
                                type="text"
                                placeholder="e.g. DL 3C AF 0001"
                                value={vehicleNo}
                                onChange={e => setVehicleNo(e.target.value.toUpperCase())}
                                required
                                autoFocus
                                style={{
                                    fontSize: 20,
                                    fontWeight: 700,
                                    letterSpacing: '0.08em',
                                    fontFamily: 'monospace',
                                    textTransform: 'uppercase',
                                    padding: '14px 16px',
                                }}
                            />
                        </div>

                        {/* Camera */}
                        <div className="form-group">
                            <label className="form-label" htmlFor="camera-id">
                                <Camera size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                                Gate Camera
                            </label>
                            {cameraLoading ? (
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--muted)', fontSize: 13, padding: '10px 0' }}>
                                    <RefreshCw size={13} style={{ animation: 'spin .8s linear infinite' }} />
                                    Loading cameras…
                                </div>
                            ) : cameras.length === 0 ? (
                                <div style={{ color: 'var(--red)', fontSize: 13, padding: '8px 0' }}>
                                    No cameras found. Add cameras in the admin panel first.
                                </div>
                            ) : (
                                <select
                                    id="camera-id"
                                    className="form-input form-select"
                                    value={cameraId}
                                    onChange={e => setCameraId(e.target.value)}
                                    required
                                >
                                    <option value="">Select camera…</option>
                                    {cameras.map(cam => (
                                        <option key={cam.id} value={cam.id}>
                                            [{cam.cameraType}] {cam.cameraLocation}
                                        </option>
                                    ))}
                                </select>
                            )}
                        </div>

                        {/* Result feedback */}
                        {result && (
                            <div
                                className={`alert ${result.ok ? 'alert-success' : 'alert-error'}`}
                                style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}
                            >
                                {result.ok
                                    ? <CheckCircle2 size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                                    : <XCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                                }
                                <div>
                                    <div style={{ fontWeight: 600 }}>{result.message}</div>
                                    {result.log && (
                                        <div style={{ fontSize: 12, marginTop: 3, opacity: 0.85 }}>
                                            {result.log.isAuthorized
                                                ? '✓ Authorized vehicle'
                                                : '⚠ Unregistered — 30-min guest window started'}
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}

                        <button
                            type="submit"
                            className="btn btn-primary btn-full"
                            disabled={submitting || !vehicleNo.trim() || !cameraId}
                            style={{
                                marginTop: 4,
                                fontSize: 15,
                                fontWeight: 700,
                                padding: '13px 0',
                                background: logType === 'ENTRY' ? 'var(--green)' : 'var(--amber)',
                            }}
                        >
                            {submitting
                                ? <span className="spinner" />
                                : logType === 'ENTRY'
                                    ? '↓ Record Entry'
                                    : '↑ Record Exit'
                            }
                        </button>
                    </form>
                </div>

                {/* ── Session History ─────────────────────────────────────── */}
                <div className="card">
                    <div className="card-header-row">
                        <h3>
                            <Clock size={15} style={{ verticalAlign: 'middle', marginRight: 6, color: 'var(--muted)' }} />
                            Session Log
                            {history.length > 0 && (
                                <span className="badge gray" style={{ marginLeft: 8, verticalAlign: 'middle' }}>
                                    {history.length}
                                </span>
                            )}
                        </h3>
                    </div>

                    {history.length === 0 ? (
                        <div className="empty" style={{ padding: '32px 20px' }}>
                            <ArrowRightLeft size={36} />
                            <p>No entries recorded yet this session</p>
                        </div>
                    ) : (
                        <div className="table-wrap">
                            <table>
                                <thead>
                                    <tr>
                                        <th>Plate</th>
                                        <th>Action</th>
                                        <th>Status</th>
                                        <th>Time</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {history.map((h, i) => (
                                        <tr key={i}>
                                            <td>
                                                {h.log?.vehicleNo
                                                    ? <span className="plate">{h.log.vehicleNo}</span>
                                                    : <span className="cell-muted">—</span>
                                                }
                                            </td>
                                            <td>
                                                <span
                                                    className={`badge ${h.log?.logType === 'ENTRY' ? 'green' : 'amber'}`}
                                                >
                                                    {h.log?.logType === 'ENTRY' ? '↓ Entry' : '↑ Exit'}
                                                </span>
                                            </td>
                                            <td>
                                                {h.ok
                                                    ? <span className="badge green">✓ Recorded</span>
                                                    : <span className="badge red">✗ Failed</span>
                                                }
                                            </td>
                                            <td className="cell-sm cell-muted">
                                                {formatTime(h.submittedAt)}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>

            </div>
        </div>
    );
}
