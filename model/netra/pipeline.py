"""
pipeline.py — Detection + recognition orchestration.

`AnprPipeline.process(frame)` is the single detection entry point of the edge
service: the Flask endpoints and the background camera loop both call it, so
the two can never drift apart.

    frame (BGR) ─▶ PlateDetector ─▶ crop ─▶ NetraRecognizer ─▶ plate record
"""
import base64
import logging
import time
from typing import List, Optional

import cv2
import numpy as np

from . import config
from .detector import PlateDetector
from .recognizer import NetraRecognizer

log = logging.getLogger(__name__)


class AnprPipeline:
    """YOLO detection + grammar-constrained recognition over a whole frame."""

    def __init__(self, ocr_mode: str = None):
        log.info("Loading YOLO plate detector: %s", config.MODEL_PATH)
        self.detector = PlateDetector()
        self.recognizer = NetraRecognizer(mode=ocr_mode)
        log.info("Detector ready (OCR mode: %s).", self.recognizer.mode)

    def warmup(self) -> None:
        """Load the OCR engines up front so the first real scan isn't slow."""
        self.recognizer.warmup()

    # ─────────────────────────────────────────────────────────────────────────

    def process(self, frame_bgr: np.ndarray, include_crops: bool = False) -> List[dict]:
        """
        Detect and read every plate in a frame.

        Args:
            frame_bgr:     BGR image (uploaded file or live camera frame).
            include_crops: attach a base64 JPEG of each plate crop, so the
                           dashboard can show what the model actually read.

        Returns one record per detected plate:
            {
              plate, valid, confidence,          # what to send to the backend
              detection_confidence, bbox, engine,
              greedy, repaired, gcld,            # per-arm strings
              grammar_score, alternatives, ms,
              crop?                              # data URI, when requested
            }
        """
        started = time.perf_counter()
        plates: List[dict] = []

        for crop, detection in self.detector.crop_plates(frame_bgr):
            crop_started = time.perf_counter()
            reading = self.recognizer.read(crop)

            record = {
                "plate":                reading["plate"],
                "valid":                reading["valid"],
                "confidence":           reading["confidence"],
                "detection_confidence": detection["confidence"],
                "bbox":                 detection["bbox"],
                "engine":               reading["engine"],
                "greedy":               reading["greedy"],
                "repaired":             reading["repaired"],
                "gcld":                 reading["gcld"],
                "grammar_score":        reading["grammar_score"],
                "alternatives":         reading["alternatives"],
                "detector_pass":        detection.get("source", "full"),
                "ms":                   round((time.perf_counter() - crop_started) * 1000, 1),
            }

            if include_crops:
                record["crop"] = _encode_jpeg(crop)

            plates.append(record)

        # Most confident plate first — the camera loop reports the head of this list.
        plates.sort(key=lambda p: (p["valid"], p["confidence"]), reverse=True)

        if plates:
            log.info(
                "Read %d plate(s) in %d ms: %s",
                len(plates),
                round((time.perf_counter() - started) * 1000),
                ", ".join(f"{p['plate'] or '?'}({p['engine']})" for p in plates),
            )

        return plates

    def best_plate(self, frame_bgr: np.ndarray) -> Optional[dict]:
        """The highest-confidence grammar-valid plate in a frame, if any."""
        for plate in self.process(frame_bgr):
            if plate["valid"] and plate["confidence"] >= config.MIN_OCR_CONFIDENCE:
                return plate
        return None


def _encode_jpeg(image_bgr: np.ndarray) -> Optional[str]:
    ok, buffer = cv2.imencode(".jpg", image_bgr, [int(cv2.IMWRITE_JPEG_QUALITY), 85])
    if not ok:
        return None
    return "data:image/jpeg;base64," + base64.b64encode(buffer).decode("ascii")


def decode_image(image_bytes: bytes) -> Optional[np.ndarray]:
    """Decode uploaded bytes into a BGR frame. Returns None if unreadable."""
    array = np.frombuffer(image_bytes, np.uint8)
    return cv2.imdecode(array, cv2.IMREAD_COLOR)
