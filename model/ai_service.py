"""
ai_service.py  —  Netra ANPR edge service (Flask)
--------------------------------------------------
Runs on the edge device attached to a campus camera. Detects license plates in
a frame, reads them with grammar-constrained decoding, and reports the result
to the DTU Rakshak Express backend.

    frame ─▶ YOLO (best.pt) ─▶ crop ─▶ PP-OCRv5 CTC lattice
                                        │
                                        ├─ grammar-constrained beam search
                                        │  over the Indian plate automaton
                                        └─ post-hoc repair fallback
                                        │
                                        ▼
                              POST /api/v1/scan  (X-Edge-Api-Key)

All model code lives in the `netra` package — this file is the service layer
only (HTTP endpoints, camera loop, backend webhook). See `netra/recognizer.py`
for what grammar-constrained decoding does and why it beats string repair.

Endpoints
---------
  GET  /health        Liveness + loaded-engine report. Used by the backend's
                      /api/v1/scan/anpr/health probe and the dashboard badge.

  POST /process       Raw detection only — returns the reading, never calls the
                      backend. Use to debug the model in isolation.

  POST /test-scan     Detection + backend webhook in one request. Send an image
                      from Postman / curl and get the full pipeline result
                      including the backend's response.

Background thread (auto-starts when CAMERA_ID is set in .env)
-------------------------------------------------------------
  Reads frames from the attached camera (USB / RTSP / video file) and POSTs
  newly-seen plates to the backend. A per-plate SCAN_COOLDOWN_SECONDS dedup
  stops a parked vehicle from hammering the backend every frame.
"""

import logging
import threading
import time
from datetime import datetime, timezone

import cv2
import requests
from dotenv import load_dotenv
from flask import Flask, jsonify, request
from flask_cors import CORS

# .env must be loaded before netra.config reads the environment.
load_dotenv()

from netra import AnprPipeline, decode_image          # noqa: E402
from netra import config                              # noqa: E402

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%H:%M:%S",
)
log = logging.getLogger("netra.service")

app = Flask(__name__)
CORS(app)

# ── Load the model once, at import ───────────────────────────────────────────
pipeline = AnprPipeline()


# ════════════════════════════════════════════════════════════════════════════
# HELPERS
# ════════════════════════════════════════════════════════════════════════════

def to_payload(record: dict) -> dict:
    """
    Add the legacy response keys to a pipeline record.

    `raw_ocr` is the unconstrained (greedy) decode — what the recognizer would
    have returned on its own. Keeping it lets the dashboard and the backend's
    `rawPlate` audit column show what the grammar actually corrected.
    """
    return {"raw_ocr": record.get("greedy", ""), **record}


def post_to_backend(plate: dict, camera_id: str) -> dict:
    """
    POST a detected plate to the Express backend /api/v1/scan.

    Raises requests.HTTPError on non-2xx responses.
    """
    payload = {
        "camera_id":        camera_id,
        "vehicle_no":       plate["plate"],
        "raw_plate":        plate.get("greedy") or plate["plate"],
        "confidence":       plate["confidence"],             # OCR confidence
        "model_confidence": plate["detection_confidence"],   # YOLO confidence
        "timestamp":        datetime.now(timezone.utc).isoformat(),
    }
    response = requests.post(
        config.BACKEND_SCAN_URL,
        json=payload,
        headers={"X-Edge-Api-Key": config.EDGE_API_KEY},
        timeout=config.BACKEND_TIMEOUT,
    )
    response.raise_for_status()
    return response.json()


def read_uploaded_frame():
    """(frame, error_response). Exactly one of the two is None."""
    if "image" not in request.files:
        return None, (jsonify({"error": "No image file. Use field name 'image'."}), 400)

    frame = decode_image(request.files["image"].read())
    if frame is None:
        return None, (jsonify({"error": "Could not decode image. Send JPG/PNG/WEBP."}), 400)

    return frame, None


# ════════════════════════════════════════════════════════════════════════════
# ENDPOINTS
# ════════════════════════════════════════════════════════════════════════════

# ── GET /health ───────────────────────────────────────────────────────────────
# Liveness probe. Reports which engines are loaded and how the service is tuned,
# so the dashboard can show the model as online/offline without sending a frame.
@app.route("/health", methods=["GET"])
def health():
    return jsonify({
        "status":       "ok",
        "service":      "netra-anpr",
        "ocr_mode":     pipeline.recognizer.mode,
        "detector":     config.MODEL_PATH,
        "camera_id":    config.CAMERA_ID or None,
        "camera_loop":  _camera_running,
        "backend_url":  config.BACKEND_SCAN_URL,
        "engines":      pipeline.recognizer.loaded_engines(),
        "timestamp":    datetime.now(timezone.utc).isoformat(),
    })


# ── POST /process ─────────────────────────────────────────────────────────────
# Raw detection only — no backend call.
# Request : multipart/form-data → field "image" (+ optional "camera_id", "crops")
# Response: { plates: [...], camera_id, timestamp }
@app.route("/process", methods=["POST"])
def process():
    frame, error = read_uploaded_frame()
    if error:
        return error

    include_crops = request.form.get("crops", "false").lower() in ("1", "true", "yes")
    plates = pipeline.process(frame, include_crops=include_crops)

    return jsonify({
        "plates":    [to_payload(p) for p in plates],
        "camera_id": request.form.get("camera_id"),
        "timestamp": datetime.now(timezone.utc).isoformat(),
    })


# ── POST /test-scan ───────────────────────────────────────────────────────────
# Full pipeline: detect → read → POST to backend → return combined result.
#
# Request  : multipart/form-data
#   image      (required) — vehicle image file
#   camera_id  (optional) — overrides CAMERA_ID env var
#
# Response : { plates: [{ ..., backend_response, backend_error }],
#              camera_id, timestamp, skipped_invalid }
@app.route("/test-scan", methods=["POST"])
def test_scan():
    frame, error = read_uploaded_frame()
    if error:
        return error

    camera_id = request.form.get("camera_id") or config.CAMERA_ID
    if not camera_id:
        return jsonify({
            "error": "camera_id is required. Pass it as a form field or set CAMERA_ID in .env."
        }), 400

    include_crops = request.form.get("crops", "false").lower() in ("1", "true", "yes")
    plates = pipeline.process(frame, include_crops=include_crops)

    enriched, skipped = [], 0

    for plate in plates:
        entry = to_payload(plate)

        if not plate["valid"] or plate["confidence"] < config.MIN_OCR_CONFIDENCE:
            entry["backend_response"] = None
            entry["backend_error"] = (
                "Plate is not a well-formed Indian registration number — not sent to backend."
                if not plate["valid"] else
                f"OCR confidence {plate['confidence']} below MIN_OCR_CONFIDENCE "
                f"{config.MIN_OCR_CONFIDENCE} — not sent to backend."
            )
            skipped += 1
            log.warning("Skipped plate: %s (%s)", plate["plate"] or "?", entry["backend_error"])
            enriched.append(entry)
            continue

        try:
            entry["backend_response"] = post_to_backend(plate, camera_id)
            entry["backend_error"] = None
            log.info("Sent %s → backend: %s", plate["plate"],
                     entry["backend_response"].get("message", "ok"))
        except requests.HTTPError as exc:
            entry["backend_response"] = None
            entry["backend_error"] = f"Backend HTTP {exc.response.status_code}: {exc.response.text}"
            log.error("Backend HTTP error for %s: %s", plate["plate"], entry["backend_error"])
        except Exception as exc:
            entry["backend_response"] = None
            entry["backend_error"] = str(exc)
            log.error("Backend call failed for %s: %s", plate["plate"], exc)

        enriched.append(entry)

    return jsonify({
        "plates":          enriched,
        "camera_id":       camera_id,
        "timestamp":       datetime.now(timezone.utc).isoformat(),
        "skipped_invalid": skipped,
    })


# ════════════════════════════════════════════════════════════════════════════
# BACKGROUND CAMERA LOOP
# Starts automatically when CAMERA_ID is set in .env.
# ════════════════════════════════════════════════════════════════════════════

_last_seen: dict[str, float] = {}   # plate → last time it was sent
_camera_running = False


def _open_capture():
    source = int(config.CAMERA_SOURCE) if config.CAMERA_SOURCE.isdigit() else config.CAMERA_SOURCE
    return cv2.VideoCapture(source), source


def _camera_loop():
    """Continuous capture → detect → read → dedup → backend POST."""
    global _camera_running

    cap, source = _open_capture()
    if not cap.isOpened():
        log.error("Cannot open camera source: %s", config.CAMERA_SOURCE)
        _camera_running = False
        return

    log.info("Camera loop started (source=%s, camera_id=%s)",
             config.CAMERA_SOURCE, config.CAMERA_ID)

    frame_index = 0

    while _camera_running:
        ok, frame = cap.read()

        if not ok:
            # A video file that ran out — rewind when VIDEO_LOOP is set.
            if config.VIDEO_LOOP and not str(source).isdigit():
                cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                continue
            log.warning("Camera frame read failed — retrying in 1s...")
            time.sleep(1)
            continue

        frame_index += 1
        if config.FRAME_SKIP > 1 and frame_index % config.FRAME_SKIP:
            continue

        try:
            plates = pipeline.process(frame)
        except Exception as exc:
            log.error("Detection error: %s", exc)
            continue

        now = time.time()
        for plate in plates:
            if not plate["valid"] or plate["confidence"] < config.MIN_OCR_CONFIDENCE:
                continue

            # Dedup: a stationary vehicle must not re-trigger every frame.
            if now - _last_seen.get(plate["plate"], 0) < config.SCAN_COOLDOWN:
                continue

            try:
                result = post_to_backend(plate, config.CAMERA_ID)
                _last_seen[plate["plate"]] = now
                log.info("[camera] %s → %s", plate["plate"],
                         result.get("data", {}).get("event", "queued"))
            except Exception as exc:
                log.error("[camera] Backend post failed for %s: %s", plate["plate"], exc)

    cap.release()
    log.info("Camera loop stopped.")


# ════════════════════════════════════════════════════════════════════════════
# STARTUP
# ════════════════════════════════════════════════════════════════════════════

if __name__ == "__main__":
    # Load the OCR engines before serving, so the first real scan is not the
    # one that pays the model-loading cost.
    pipeline.warmup()

    if config.CAMERA_ID:
        _camera_running = True
        threading.Thread(target=_camera_loop, daemon=True).start()
        log.info("Camera loop thread started (CAMERA_ID=%s)", config.CAMERA_ID)
    else:
        log.info("CAMERA_ID not set — camera loop disabled. "
                 "Use /process or /test-scan for manual scans.")

    app.run(host="0.0.0.0", port=config.SERVICE_PORT, debug=False)
