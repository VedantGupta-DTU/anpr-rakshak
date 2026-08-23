"""
config.py — Runtime configuration for the Netra ANPR edge service.

Every value is read from the environment (model/.env, loaded by ai_service.py
via python-dotenv) so an edge device is reconfigured by editing .env only —
never by editing code.
"""
import os

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _s(key: str, default: str) -> str:
    """A key present-but-blank in .env means "use the default", not "empty"."""
    return (os.getenv(key) or "").strip() or default


def _f(key: str, default: float) -> float:
    return float(_s(key, str(default)))


def _i(key: str, default: int) -> int:
    return int(_s(key, str(default)))


def _b(key: str, default: bool) -> bool:
    return _s(key, str(default)).lower() in ("1", "true", "yes", "on")


# ── Detection (YOLO) ─────────────────────────────────────────────────────────
MODEL_PATH           = _s("YOLO_MODEL_PATH", os.path.join(BASE_DIR, "best.pt"))
CONFIDENCE_THRESHOLD = _f("CONFIDENCE_THRESHOLD", 0.35)
IOU_THRESHOLD        = _f("IOU_THRESHOLD", 0.45)

# Crop padding. The recognition lattice is driven directly by the crop, with no
# second text-detection stage in front of it, and PP-OCRv5 resizes whatever it
# is handed to 48 px tall — background padded around the plate eats that budget
# and measurably degrades the read. Padding is therefore a small fraction of the
# detected box (scale-invariant across camera resolutions), capped in pixels.
CROP_PAD_RATIO       = _f("CROP_PAD_RATIO", 0.0)
EXPAND_PADDING       = _i("EXPAND_PADDING", 8)

# CLAHE-enhanced second detection pass — costs one extra YOLO forward per frame
# and recovers plates in low light. Disable on very slow edge hardware.
DETECT_CLAHE_PASS    = _b("DETECT_CLAHE_PASS", True)

# Multi-scale tiling fallback: only fires when the full-resolution passes find
# nothing. Catches small/distant plates in wide CCTV shots (4 extra forwards).
DETECT_TILING        = _b("DETECT_TILING", True)


# ── Recognition (OCR) ────────────────────────────────────────────────────────
# gcld   — grammar-constrained CTC lattice decoding only (fast, ~90 ms/plate)
# repair — PaddleOCR pipeline + IndianPlateFormatter post-hoc repair only
# auto   — run gcld, fall back to repair when the grammar rejects everything
OCR_MODE     = _s("OCR_MODE", "auto").lower()

LAMBDA_G     = _f("GCLD_LAMBDA_G", 1.0)      # grammar weight in shallow fusion
BEAM_WIDTH   = _i("GCLD_BEAM_WIDTH", 24)     # CTC prefix beam width
NBEST        = _i("GCLD_NBEST", 8)           # hypotheses kept per variant
CROP_PAD     = _i("GCLD_CROP_PAD", 6)        # replicate border added to crops
BIKE_ASPECT_THRESHOLD = _f("BIKE_ASPECT_THRESHOLD", 0.7)  # h/w above this = 2-line

# Restrict the grammar to the modern RTO standard series: the registration must
# end in exactly four digits. This removes the truncated hypotheses that cause
# most wrong reads, and measurably improves accuracy. It structurally excludes
# the Bharat (BH) series and legacy 1-3 digit numbers (e.g. KL01AU585) — those
# fall through to the repair arm, which applies no grammar, so they are still
# read. Set false to let the constrained decoder handle them too.
STRICT_MODERN = _b("STRICT_MODERN_PLATES", True)

# Minimum OCR confidence before a plate is reported to the backend.
MIN_OCR_CONFIDENCE = _f("MIN_OCR_CONFIDENCE", 0.0)

# ── Backend integration ──────────────────────────────────────────────────────
BACKEND_SCAN_URL = _s("BACKEND_SCAN_URL", "http://localhost:5000/api/v1/scan")
EDGE_API_KEY     = os.getenv("EDGE_API_KEY", "")
BACKEND_TIMEOUT  = _i("BACKEND_TIMEOUT", 10)

# ── Camera loop ──────────────────────────────────────────────────────────────
CAMERA_ID     = os.getenv("CAMERA_ID", "")
CAMERA_SOURCE = _s("CAMERA_SOURCE", "0")
SCAN_COOLDOWN = _i("SCAN_COOLDOWN_SECONDS", 30)
FRAME_SKIP    = _i("FRAME_SKIP", 1)
VIDEO_LOOP    = _b("VIDEO_LOOP", False)

# ── Service ──────────────────────────────────────────────────────────────────
SERVICE_PORT = _i("MODEL_SERVICE_PORT", 5001)
