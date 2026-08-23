/**
 * AnprScan.jsx — AI Plate Scanner
 *
 * Upload a vehicle photo, let the Netra ANPR model read the number plate, then
 * confirm it into the entry/exit log. The read is deliberately separate from
 * the commit: the model shows what it saw and the operator approves it, because
 * a wrong OCR result committed straight to the log is a permanent bad record.
 *
 * The panel also surfaces what the model actually did — the unconstrained
 * decode, the post-hoc repair, and the grammar-constrained result — so a guard
 * can see why a plate was corrected instead of trusting a black box.
 *
 * Uses the shared design system classes: .main, .topbar, .card, .badge, .btn…
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { getCameras } from '../api/camera.service';
import { scanImage, getAnprHealth } from '../api/anpr.service';
import {
    ScanLine, Upload, Camera, CheckCircle2, XCircle, Loader2,
    Cpu, Sparkles, ImageOff, ArrowRight, RefreshCw,
} from 'lucide-react';
import './AnprScan.css';

// ─────────────────────────────────────────────────────────────────────────────

const pct = (value) => `${Math.round((value ?? 0) * 100)}%`;

/** Confidence → badge colour. Thresholds match the gate-review guidance. */
function confidenceTone(confidence) {
    if (confidence >= 0.6) return 'green';
    if (confidence >= 0.35) return 'amber';
    return 'red';
}

const ENGINE_LABEL = {
    gcld:   'Grammar-constrained decoding',
    repair: 'Post-hoc repair fallback',
};

// ─────────────────────────────────────────────────────────────────────────────

export default function AnprScan() {
    const fileInputRef = useRef(null);

    // ── Model service status ─────────────────────────────────────────────────
    const [health, setHealth] = useState(null);

    // ── Cameras ──────────────────────────────────────────────────────────────
    const [cameras, setCameras] = useState([]);
    const [cameraId, setCameraId] = useState('');

    // ── Selected image ───────────────────────────────────────────────────────
    const [file, setFile] = useState(null);
    const [preview, setPreview] = useState(null);

    // ── Scan state ───────────────────────────────────────────────────────────
    const [scanning, setScanning] = useState(false);
    const [committing, setCommitting] = useState(false);
    const [result, setResult] = useState(null);     // { plates, best }
    const [feedback, setFeedback] = useState(null); // { ok, message }
    const [history, setHistory] = useState([]);

    // ── Load cameras + model health ──────────────────────────────────────────
    const refreshHealth = useCallback(() => {
        getAnprHealth()
            .then(res => setHealth(res.data?.data ?? { online: false }))
            .catch(() => setHealth({ online: false, error: 'Backend unreachable' }));
    }, []);

    useEffect(() => {
        refreshHealth();

        getCameras()
            .then(res => {
                const all = res.data?.data ?? [];
                const gateFirst = [...all].sort((a, b) => {
                    const isGate = c => ['ENTRY', 'EXIT', 'BOTH'].includes(c.cameraType);
                    return isGate(b) - isGate(a);
                });
                setCameras(gateFirst);
                if (gateFirst.length) setCameraId(gateFirst[0].id);
            })
            .catch(() => setCameras([]));
    }, [refreshHealth]);

    // Revoke the object URL when the preview changes or the page unmounts.
    useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

    // ── File selection ───────────────────────────────────────────────────────
    const selectFile = useCallback((picked) => {
        if (!picked) return;
        setFile(picked);
        setPreview(prev => {
            if (prev) URL.revokeObjectURL(prev);
            return URL.createObjectURL(picked);
        });
        setResult(null);
        setFeedback(null);
    }, []);

    const handleDrop = useCallback((event) => {
        event.preventDefault();
        selectFile(event.dataTransfer.files?.[0]);
    }, [selectFile]);

    // ── Scan (read only — nothing is logged) ─────────────────────────────────
    const handleScan = useCallback(async () => {
        if (!file) return;
        setScanning(true);
        setFeedback(null);
        setResult(null);
        try {
            const res = await scanImage(file, cameraId, false);
            const data = res.data?.data ?? {};
            setResult(data);
            if (!data.plates?.length) {
                setFeedback({ ok: false, message: 'No number plate found in this image.' });
            }
        } catch (err) {
            setFeedback({
                ok: false,
                message: err.response?.data?.message ?? 'Scan failed. Is the model service running?',
            });
            refreshHealth();
        } finally {
            setScanning(false);
        }
    }, [file, cameraId, refreshHealth]);

    // ── Commit (writes a real gate scan) ─────────────────────────────────────
    const handleCommit = useCallback(async () => {
        if (!file || !cameraId) return;
        setCommitting(true);
        setFeedback(null);
        try {
            const res = await scanImage(file, cameraId, true);
            const data = res.data?.data ?? {};
            const message = res.data?.message ?? 'Scan recorded';
            setFeedback({ ok: true, message });
            if (data.committed) {
                setHistory(prev => [
                    { ...data.committed, confidence: data.best?.confidence, at: new Date() },
                    ...prev.slice(0, 7),
                ]);
            }
        } catch (err) {
            setFeedback({
                ok: false,
                message: err.response?.data?.message ?? 'Could not record this scan.',
            });
        } finally {
            setCommitting(false);
        }
    }, [file, cameraId]);

    const best = result?.best;
    const online = health?.online;

    // ─────────────────────────────────────────────────────────────────────────

    return (
        <div className="main anpr-page">

            {/* ── Topbar ─────────────────────────────────────────────────── */}
            <div className="topbar">
                <div>
                    <h2>
                        <ScanLine size={20} style={{ verticalAlign: 'middle', marginRight: 8, color: 'var(--purple)' }} />
                        AI Plate Scanner
                    </h2>
                    <p>Read a number plate from a photo and log it at the gate</p>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span
                        className={`badge ${online ? 'green' : 'red'}`}
                        title={health?.error ?? health?.detector ?? ''}
                    >
                        <Cpu size={11} />
                        {online ? `Model online · ${health?.ocr_mode ?? ''}` : 'Model offline'}
                    </span>
                    <button className="btn btn-icon" onClick={refreshHealth} title="Re-check model service">
                        <RefreshCw size={14} />
                    </button>
                    <img src="/dtu-logo.png" alt="DTU" className="topbar-logo" />
                </div>
            </div>

            {!online && (
                <div className="alert alert-error" style={{ marginBottom: 16 }}>
                    The ANPR model service is not reachable.
                    Start it with <code>python ai_service.py</code> in the <code>model/</code> folder.
                    {health?.error ? ` (${health.error})` : ''}
                </div>
            )}

            <div className="anpr-grid">

                {/* ── Left: image + controls ─────────────────────────────── */}
                <div className="card">
                    <div className="card-header-row">
                        <h3>Vehicle Photo</h3>
                        {file && (
                            <button
                                className="btn btn-secondary"
                                style={{ padding: '6px 12px', fontSize: 13 }}
                                onClick={() => { setFile(null); setPreview(null); setResult(null); setFeedback(null); }}
                            >
                                Clear
                            </button>
                        )}
                    </div>

                    <div
                        className={`anpr-dropzone ${preview ? 'has-image' : ''}`}
                        onClick={() => fileInputRef.current?.click()}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={handleDrop}
                    >
                        {preview ? (
                            <img src={preview} alt="Selected vehicle" />
                        ) : (
                            <div className="anpr-dropzone-empty">
                                <Upload size={28} />
                                <p>Drop a photo here, or click to choose</p>
                                <span>JPG, PNG or WEBP · up to 10 MB</span>
                            </div>
                        )}
                    </div>

                    <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        capture="environment"
                        hidden
                        onChange={(e) => selectFile(e.target.files?.[0])}
                    />

                    <div className="form-group" style={{ marginTop: 16 }}>
                        <label className="form-label">
                            <Camera size={13} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                            Gate camera
                        </label>
                        <select
                            className="form-select"
                            value={cameraId}
                            onChange={(e) => setCameraId(e.target.value)}
                        >
                            {cameras.length === 0 && <option value="">No cameras registered</option>}
                            {cameras.map(camera => (
                                <option key={camera.id} value={camera.id}>
                                    {camera.cameraLocation} · {camera.cameraType}
                                </option>
                            ))}
                        </select>
                        {cameras.length === 0 && (
                            <p className="anpr-field-note">
                                A scan is logged against a gate camera, so one must exist before
                                you can confirm a reading. Add one on the Cameras page.
                            </p>
                        )}
                    </div>

                    <button
                        className="btn btn-primary btn-full"
                        disabled={!file || scanning || !online}
                        onClick={handleScan}
                    >
                        {scanning
                            ? <><Loader2 size={16} className="anpr-spin" /> Reading plate…</>
                            : <><Sparkles size={16} /> Read Plate</>}
                    </button>
                </div>

                {/* ── Right: result ──────────────────────────────────────── */}
                <div className="card">
                    <div className="card-header-row">
                        <h3>Reading</h3>
                        {result?.plates?.length > 0 && (
                            <span className="badge blue">
                                {result.plates.length} plate{result.plates.length > 1 ? 's' : ''} detected
                            </span>
                        )}
                    </div>

                    {feedback && (
                        <div className={`alert ${feedback.ok ? 'alert-success' : 'alert-error'}`}>
                            {feedback.ok ? <CheckCircle2 size={15} /> : <XCircle size={15} />}
                            {feedback.message}
                        </div>
                    )}

                    {!result && !scanning && (
                        <div className="empty">
                            <ImageOff size={32} />
                            <p>No scan yet</p>
                            <span>Choose a vehicle photo and read the plate.</span>
                        </div>
                    )}

                    {scanning && (
                        <div className="empty">
                            <Loader2 size={32} className="anpr-spin" />
                            <p>Running detection and decoding…</p>
                        </div>
                    )}

                    {best && (
                        <>
                            <div className="anpr-result">
                                {best.crop && <img className="anpr-crop" src={best.crop} alt="Detected plate" />}
                                <div className="plate anpr-plate">{best.plate}</div>

                                <div className="anpr-meta">
                                    <span className={`badge ${confidenceTone(best.confidence)}`}>
                                        OCR {pct(best.confidence)}
                                    </span>
                                    <span className="badge blue">
                                        Detection {pct(best.detection_confidence)}
                                    </span>
                                    <span className="badge purple">
                                        {ENGINE_LABEL[best.engine] ?? best.engine}
                                    </span>
                                </div>
                            </div>

                            {/* What the model corrected — greedy → final */}
                            {best.greedy && best.greedy !== best.plate && (
                                <div className="anpr-decode">
                                    <span className="anpr-decode-label">Raw decode</span>
                                    <code className="anpr-decode-raw">{best.greedy}</code>
                                    <ArrowRight size={14} />
                                    <code className="anpr-decode-final">{best.plate}</code>
                                </div>
                            )}

                            {best.alternatives?.length > 0 && (
                                <div className="anpr-alts">
                                    <span className="anpr-decode-label">Other candidates</span>
                                    {best.alternatives.map(alt => (
                                        <button
                                            key={alt.plate}
                                            type="button"
                                            className="anpr-alt"
                                            title={`Confidence ${pct(alt.confidence)}`}
                                        >
                                            {alt.plate}<em>{pct(alt.confidence)}</em>
                                        </button>
                                    ))}
                                </div>
                            )}

                            <button
                                className="btn btn-primary btn-full"
                                style={{ marginTop: 16 }}
                                disabled={committing || !cameraId}
                                onClick={handleCommit}
                                title={!cameraId ? 'Select a gate camera first' : undefined}
                            >
                                {committing
                                    ? <><Loader2 size={16} className="anpr-spin" /> Recording…</>
                                    : <><CheckCircle2 size={16} /> Confirm &amp; Log Entry</>}
                            </button>
                            <p className={`anpr-hint ${cameraId ? '' : 'warn'}`}>
                                {cameraId
                                    ? 'Check the number against the vehicle before confirming — this writes to the permanent entry/exit log.'
                                    : 'Select a gate camera above to enable logging — a scan has to be recorded against a camera.'}
                            </p>
                        </>
                    )}

                    {result && !best && result.plates?.length > 0 && (
                        <div className="alert alert-error">
                            <XCircle size={15} />
                            A plate was detected but could not be read as a valid Indian
                            registration number. Use Manual Entry instead.
                        </div>
                    )}
                </div>
            </div>

            {/* ── Recently logged ────────────────────────────────────────── */}
            {history.length > 0 && (
                <div className="card" style={{ marginTop: 20 }}>
                    <div className="card-header-row"><h3>Logged This Session</h3></div>
                    <div className="anpr-history">
                        {history.map((entry, index) => (
                            <div key={`${entry.vehicleNo}-${index}`} className="anpr-history-row">
                                <span className="plate">{entry.vehicleNo}</span>
                                <span className="cell-sm-muted">
                                    {new Date(entry.at).toLocaleTimeString('en-IN', {
                                        hour: '2-digit', minute: '2-digit', second: '2-digit',
                                    })}
                                </span>
                                <span className={`badge ${confidenceTone(entry.confidence)}`}>
                                    {pct(entry.confidence)}
                                </span>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}
