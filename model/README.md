# DTU Rakshak — Netra ANPR Model Service

> **Edge-deployed Flask microservice** that detects vehicle number plates with YOLO and reads them with **grammar-constrained decoding**, then reports detections to the main Express backend over a secure webhook.

---

## Table of Contents

1. [Overview](#1-overview)
2. [How It Works — Full Workflow](#2-how-it-works--full-workflow)
3. [Why Grammar-Constrained Decoding](#3-why-grammar-constrained-decoding)
4. [Project Structure](#4-project-structure)
5. [Setup & Running](#5-setup--running)
6. [Environment Variables](#6-environment-variables)
7. [API Reference](#7-api-reference)
8. [Code Architecture (for future engineers)](#8-code-architecture-for-future-engineers)
9. [Tuning & Extending](#9-tuning--extending)

---

## 1. Overview

This service runs **on the edge device** (a Raspberry Pi, Jetson Nano, or any machine attached to a CCTV camera). It is **not** part of the Node.js backend server — it is a separate Python process.

| Responsibility | Who does it |
|---|---|
| Detect the number plate region in a frame | YOLO (`best.pt`) |
| Read the plate text | PP-OCRv5 CTC recognizer + grammar-constrained decoder |
| Guarantee a well-formed Indian registration number | `netra/gcd/` plate automaton |
| Decide ENTRY / EXIT / UNAUTHORIZED | **Express backend** (`scan.worker.js`) |
| Store logs in the DB | **Express backend** |
| Show logs and scans to operators | **React frontend** |

The model service's only job: **take an image → find a plate → read it → send the text to the backend.**

It is used two ways:

- **Autonomously**, from a camera wired to the device (the background camera loop).
- **On demand**, by the dashboard: a guard uploads a photo, the backend proxies it here via `POST /api/v1/scan/anpr`, and the reading comes back for confirmation.

---

## 2. How It Works — Full Workflow

```
┌──────────────────────────────────────────────────────────────┐
│                 Edge Device (this service)                    │
│                                                              │
│  ┌──────────────┐   ┌──────────────┐   ┌──────────────────┐  │
│  │  Camera /    │   │  /test-scan  │   │  Backend proxy   │  │
│  │  USB / RTSP  │   │  (Postman)   │   │  /process        │  │
│  └──────┬───────┘   └──────┬───────┘   └────────┬─────────┘  │
│         │ frames           │ upload             │ upload     │
│         ▼                  ▼                    ▼            │
│  ┌────────────────────────────────────────────────────────┐  │
│  │            AnprPipeline.process(frame)                 │  │
│  │                                                        │  │
│  │  1. PlateDetector (YOLO best.pt)                       │  │
│  │     • raw pass + CLAHE pass, merged with IoU NMS       │  │
│  │     • upscaled-tile retry when nothing is found        │  │
│  │                                                        │  │
│  │  2. NetraRecognizer — 3 TTA variants per crop          │  │
│  │     (raw, CLAHE, gamma), each decoded to a [T,C]       │  │
│  │     CTC posterior grid by PP-OCRv5                     │  │
│  │                                                        │  │
│  │       Arm A  greedy   — unconstrained CTC argmax       │  │
│  │       Arm B  repair   — A patched by the formatter     │  │
│  │       Arm C  gcld     — grammar-constrained beam       │  │
│  │                         search, N-bests fused          │  │
│  │                                                        │  │
│  │  3. Two-line bike plates: top/bottom strip lattices    │  │
│  │     are concatenated in time and decoded jointly,      │  │
│  │     so the grammar spans the line break                │  │
│  └───────────────────────┬────────────────────────────────┘  │
│                          │                                   │
│  4. post_to_backend() ───┼───────────────────────────────────┼──▶
│     POST /api/v1/scan    │                                   │
│     Header: X-Edge-Api-Key                                   │
│     Body: { camera_id, vehicle_no, raw_plate,                │
│             confidence, model_confidence, timestamp }        │
└──────────────────────────────────────────────────────────────┘
                           │
                           ▼
              ┌────────────────────────┐
              │   Express Backend      │
              │  scan.controller.js    │
              │   → BullMQ → worker    │
              │  • ENTRY / EXIT logic  │
              │  • Redis session keys  │
              │  • Overstay alerts     │
              └────────────────────────┘
```

### Two operating modes

| Mode | How triggered | Use case |
|------|--------------|----------|
| **Live camera loop** | `CAMERA_ID` set in `.env`, auto-starts at startup | Production — camera wired to the edge device |
| **On-demand scan** | `POST /process` or `/test-scan` | Dashboard scanner, Postman, development |

---

## 3. Why Grammar-Constrained Decoding

An Indian registration number is not free text — it is a regular language: a state code, a district number, a series, and a number. The conventional pipeline ignores that until it is too late: it takes the recognizer's argmax string, then tries to repair it.

Repair operates on a string that has already thrown away the recognizer's probability mass. **Grammar-constrained lattice decoding (GCLD)** searches inside the language instead:

```
y* = argmax        log P(y | x)  +  λ_g · w_G(y)
     y ∈ L(G)
```

so a character that was merely *second-best* at a grammar-critical position stays recoverable. Every string the decoder returns is a well-formed registration number by construction.

A real read from `model/images/image.png`:

| Arm | Output | |
|---|---|---|
| greedy | `EDL3CC02760` | phantom `E` from a plate rivet; `O` read as `0` |
| repair | `ED 13 CCO 2760` | cannot undo what argmax discarded |
| **gcld** | **`DL3CCO2760`** | correct |

On a 26-image labelled set (24 hard real-world photos from the research repo plus this repo's samples), the arms rank **gcld > repair > greedy** — the same ordering the research benchmark reports.

The decoder, the plate automaton and the RTO tables in `netra/gcd/` come from the Netra ANPR research repository; `netra/indian_plate_formatter.py` is the repair logic it is measured against.

---

## 4. Project Structure

```
model/
├── ai_service.py             ← Flask service layer: endpoints, camera loop, webhook
├── netra/                    ← the ANPR engine (no HTTP knowledge)
│   ├── pipeline.py           ← AnprPipeline: detect → crop → read
│   ├── detector.py           ← YOLO detection over in-memory frames
│   ├── recognizer.py         ← the three decoding arms
│   ├── config.py             ← every tunable, read from .env
│   ├── indian_plate_formatter.py   ← post-hoc repair (the baseline)
│   └── gcd/                  ← grammar-constrained decoding
│       ├── plate_dfa.py      ← weighted automaton of the plate grammar
│       ├── ctc_decoder.py    ← constrained CTC prefix beam search
│       ├── paddle_lattice.py ← PP-OCRv5 per-timestep posteriors
│       └── rto_data.py       ← verified state codes + district ranges
├── best.pt                   ← trained YOLO weights for plate detection
├── glm_numberplate_det.py    ← archived GLM-OCR prototype, no longer used
├── .env                      ← local config (not committed)
├── requirements.txt
└── images/                   ← sample images
```

---

## 5. Setup & Running

### Prerequisites
- Python 3.10+
- A CUDA GPU is optional — everything falls back to CPU

### Install

```bash
cd model
python -m venv venv
source venv/bin/activate      # Windows: venv\Scripts\activate
pip install -r requirements.txt
```

### Configure

```bash
cp .env.example .env          # then edit it
```

At minimum set `EDGE_API_KEY` (must match `Backend/.env`) and, for live camera mode, `CAMERA_ID`.

### Run

```bash
python ai_service.py
```

The service starts on **port 5001**.

- `CAMERA_ID` set → the camera loop starts automatically.
- Not set → only the HTTP endpoints are active.

> **On first run** the PP-OCRv5 models (~20 MB, far smaller than the 2.65 GB GLM-OCR model this service previously used) download to `~/.paddlex/official_models`. Later starts are fast.

---

## 6. Environment Variables

All variables live in `model/.env`, loaded at startup by `python-dotenv`. A variable left blank falls back to its default. See `.env.example` for the annotated list.

| Variable | Default | Description |
|----------|---------|-------------|
| `BACKEND_SCAN_URL` | `http://localhost:5000/api/v1/scan` | Express scan endpoint |
| `EDGE_API_KEY` | _(empty)_ | Shared secret — must match `Backend/.env` |
| `CAMERA_ID` | _(empty)_ | Camera UUID; blank disables the camera loop |
| `CAMERA_SOURCE` | `0` | USB index, `rtsp://…` URL, or a video file path |
| `VIDEO_LOOP` | `false` | Restart a video file when it ends |
| `FRAME_SKIP` | `1` | Process every Nth frame |
| `SCAN_COOLDOWN_SECONDS` | `30` | Per-plate resend suppression |
| `MODEL_SERVICE_PORT` | `5001` | Port this service listens on |
| `CONFIDENCE_THRESHOLD` | `0.35` | Minimum YOLO detection confidence |
| `IOU_THRESHOLD` | `0.45` | NMS IoU threshold |
| `DETECT_CLAHE_PASS` | `true` | Second contrast-enhanced detection pass |
| `DETECT_TILING` | `true` | Upscaled-tile retry for small/distant plates |
| `CROP_PAD_RATIO` | `0.0` | Crop padding as a fraction of the box |
| `EXPAND_PADDING` | `8` | Pixel cap on that padding |
| `OCR_MODE` | `auto` | `auto` \| `gcld` \| `repair` |
| `STRICT_MODERN_PLATES` | `true` | Constrain to registrations ending in 4 digits |
| `GCLD_LAMBDA_G` | `1.0` | Grammar weight in shallow fusion |
| `GCLD_BEAM_WIDTH` | `24` | CTC prefix beam width |
| `GCLD_NBEST` | `8` | Hypotheses kept per variant |
| `GCLD_CROP_PAD` | `6` | Replicate border added to each crop |
| `BIKE_ASPECT_THRESHOLD` | `0.7` | h/w above this = two-line plate |
| `MIN_OCR_CONFIDENCE` | `0.0` | Below this, a plate is shown but not sent |
| `PADDLE_REC_MODEL_DIR` | _(auto)_ | Override the PP-OCRv5 recognizer location |

---

## 7. API Reference

### `GET /health`

Liveness probe. Reports the loaded engines and the active tuning, so the dashboard can show the model as online without sending a frame.

```json
{
  "status": "ok", "service": "netra-anpr", "ocr_mode": "auto",
  "detector": "/path/to/best.pt", "camera_loop": false,
  "engines": { "gcld": true, "repair": false },
  "backend_url": "http://localhost:5000/api/v1/scan",
  "timestamp": "2026-02-25T04:54:00.000Z"
}
```

---

### `POST /process`

**Purpose:** detection + reading only. Never calls the backend — use it to debug the model in isolation. This is also the endpoint the Express backend proxies for the dashboard scanner.

**Request:** `multipart/form-data`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `image` | File | ✅ | Vehicle image (JPG / PNG / WEBP) |
| `camera_id` | text | ❌ | Echoed back for traceability |
| `crops` | text | ❌ | `true` attaches a base64 JPEG of each plate crop |

**Response:**
```json
{
  "plates": [{
    "plate":                "DL3CCO2760",
    "valid":                true,
    "confidence":           0.7699,
    "detection_confidence": 0.9237,
    "engine":               "gcld",
    "greedy":               "EDL3CC02760",
    "repaired":             "ED 13 CCO 2760",
    "gcld":                 "DL3CCO2760",
    "raw_ocr":              "EDL3CC02760",
    "grammar_score":        -0.6,
    "alternatives":         [{ "plate": "DL3CC2760", "confidence": 0.57 }],
    "bbox":                 [44, 68, 143, 101],
    "detector_pass":        "full",
    "ms":                   398.7
  }],
  "camera_id": "optional-value",
  "timestamp": "2026-02-25T04:54:00.000Z"
}
```

Plates come back best-first (grammar-valid, then by confidence). `raw_ocr` is an alias of `greedy`, kept so existing consumers of the old response shape keep working.

---

### `POST /test-scan`

**Purpose:** full end-to-end test — reads the plate **and** posts it to the Express backend. Returns both the reading and the backend's response.

**Request:** `multipart/form-data`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `image` | File | ✅ | Vehicle image |
| `camera_id` | text | ❌ | Overrides `CAMERA_ID` for this request |
| `crops` | text | ❌ | `true` attaches base64 plate crops |

Each plate gains `backend_response` and `backend_error`. Plates that are not well-formed registrations — or that fall below `MIN_OCR_CONFIDENCE` — are reported with `backend_response: null` and counted in `skipped_invalid`; other plates in the same image are still sent.

```bash
curl -X POST http://localhost:5001/test-scan \
  -F "image=@./images/image.png" \
  -F "camera_id=<your-camera-uuid>"
```

---

## 8. Code Architecture (for future engineers)

```
ai_service.py                    ← service layer ONLY
│   load_dotenv() → netra.config reads the environment
│   pipeline = AnprPipeline()    ← loaded once, at import
│
├── to_payload()                 ← adds the legacy `raw_ocr` key
├── post_to_backend()            ← the single network exit point
├── read_uploaded_frame()        ← shared multipart decoding
├── GET /health, POST /process, POST /test-scan
└── _camera_loop()               ← daemon thread, dedup via _last_seen

netra/pipeline.py
└── AnprPipeline.process(frame)  ← the single detection entry point

netra/detector.py                ← YOLO, in-memory frames only
netra/recognizer.py              ← the three arms; engines load lazily
netra/gcd/                       ← the decoder and the plate grammar
```

### Key design rules to maintain

1. **`AnprPipeline.process()` is the single detection entry point.** The endpoints and the camera loop both call it — never duplicate detect/read logic in a handler.
2. **`post_to_backend()` is the single network exit point.** If the backend contract changes, only that function changes.
3. **`/process` never calls the backend.** Keep it that way — it is the isolation test tool.
4. **`netra/` knows nothing about HTTP; `ai_service.py` knows nothing about YOLO.** That boundary is what lets the engine be tested without a server.
5. **All config comes from `.env` via `netra/config.py`.** No hardcoded URLs, keys, paths or thresholds anywhere else.
6. **The camera loop is a daemon thread.** It exits with the process. Never put a `while True` in the Flask startup path.
7. **Crops stay tight.** The recognizer resizes a crop to 48 px tall and has no text-detection stage in front of it, so padded-in background costs plate resolution directly. This is why `CROP_PAD_RATIO` defaults to `0.0`.

---

## 9. Tuning & Extending

### The model reads plates but misses some characters
Raise the crop quality before touching the decoder: check `CONFIDENCE_THRESHOLD` (is the box tight?) and leave `CROP_PAD_RATIO` at `0.0`. Only raise it if your camera's boxes visibly clip characters.

### Bharat-series or legacy short-number plates are misread
Set `STRICT_MODERN_PLATES=false`. The strict grammar requires a registration to end in four digits, which excludes the BH series and legacy 1–3 digit numbers. With `OCR_MODE=auto` those plates already fall through to the repair arm, which applies no grammar — turning strict mode off lets the constrained decoder handle them too, at some cost on ordinary plates.

### The service is too slow on this hardware
Set `OCR_MODE=gcld` (skips loading the second engine entirely), raise `FRAME_SKIP`, lower `GCLD_BEAM_WIDTH`, and turn off `DETECT_CLAHE_PASS` and `DETECT_TILING` — each removes a YOLO forward pass per frame.

### Add a new endpoint
```python
@app.route("/your-endpoint", methods=["POST"])
def your_endpoint():
    frame, error = read_uploaded_frame()
    if error:
        return error
    plates = pipeline.process(frame)     # always use the shared pipeline
    return jsonify({"plates": [to_payload(p) for p in plates]})
```

### Change the plate grammar
Edit `netra/gcd/plate_dfa.py` (the automaton and its soft priors) or `netra/gcd/rto_data.py` (state codes and district ranges). Both are consumed by the decoder at construction time — no other file needs to change.

### Train a new YOLO model
Replace `best.pt` (or point `YOLO_MODEL_PATH` at the new weights) and restart.

### Connect to an IP camera
```ini
CAMERA_SOURCE=rtsp://username:password@192.168.1.100:554/stream
```
