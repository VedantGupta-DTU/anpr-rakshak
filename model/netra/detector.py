"""
detector.py — YOLO license-plate detection for the edge service.

Adapted from the Netra ANPR research pipeline (`plate_detector.py`), with one
structural change: every entry point takes an **in-memory BGR frame** instead
of a file path. The edge service receives uploaded bytes and live camera
frames, so round-tripping through a temp file on every frame would dominate
the latency budget.

Detection strategy (unchanged from the research pipeline):
  1. YOLO on the raw frame.
  2. YOLO on a CLAHE-enhanced copy — recovers plates in low light / glare.
  3. Merge both passes with IoU non-maximum suppression.
  4. If nothing was found, retry with 2x2 overlapping upscaled tiles, which
     catches the small/distant plates typical of wide CCTV shots.
"""
from typing import List, Optional, Tuple

import cv2
import numpy as np
from ultralytics import YOLO

from . import config


class PlateDetector:
    """YOLO-based license plate detector operating on BGR numpy frames."""

    def __init__(self, model_path: str = None, confidence: float = None):
        self.model_path = model_path or config.MODEL_PATH
        self.confidence = confidence if confidence is not None else config.CONFIDENCE_THRESHOLD
        self.model = YOLO(self.model_path)

    # ── Detection ────────────────────────────────────────────────────────────

    def detect(self, image_bgr: np.ndarray) -> List[dict]:
        """
        Detect plates in a BGR frame.

        Returns a list of { bbox: [x1, y1, x2, y2], confidence, source }.
        """
        detections = self._parse(self.model(image_bgr, conf=self.confidence, verbose=False))

        if config.DETECT_CLAHE_PASS:
            enhanced = self._enhance(image_bgr)
            for det in self._parse(self.model(enhanced, conf=self.confidence, verbose=False)):
                det["source"] = "clahe"
                detections.append(det)

        merged = self._nms(detections)

        if not merged and config.DETECT_TILING:
            merged = self._detect_with_tiles(image_bgr)

        return merged

    def crop_plates(self, image_bgr: np.ndarray,
                    padding: int = None) -> List[Tuple[np.ndarray, dict]]:
        """Detect and crop every plate. Returns [(crop_bgr, detection), ...]."""
        h, w = image_bgr.shape[:2]

        crops = []
        for det in self.detect(image_bgr):
            x1, y1, x2, y2 = det["bbox"]

            # Keep the crop tight — see config.CROP_PAD_RATIO. A fixed pixel
            # padding that is harmless on a 400 px plate swallows a 90 px one.
            if padding is None:
                box = max(x2 - x1, y2 - y1)
                pad = min(config.EXPAND_PADDING, int(round(box * config.CROP_PAD_RATIO)))
            else:
                pad = padding

            cx1, cy1 = max(0, x1 - pad), max(0, y1 - pad)
            cx2, cy2 = min(w, x2 + pad), min(h, y2 + pad)

            crop = image_bgr[cy1:cy2, cx1:cx2]
            if crop.size == 0:
                continue
            crops.append((crop, det))

        return crops

    # ── Internals ────────────────────────────────────────────────────────────

    def _detect_with_tiles(self, image: np.ndarray,
                           grid: Tuple[int, int] = (2, 2),
                           overlap: float = 0.25,
                           scale: float = 2.0) -> List[dict]:
        """Upscaled overlapping tiles; boxes mapped back to frame coordinates."""
        h, w = image.shape[:2]
        rows, cols = grid
        tile_h, tile_w = int(h / rows * (1 + overlap)), int(w / cols * (1 + overlap))
        step_y, step_x = int(h / rows), int(w / cols)

        found: List[dict] = []
        for r in range(rows):
            for c in range(cols):
                y0 = max(0, r * step_y - int(tile_h * overlap / 2))
                x0 = max(0, c * step_x - int(tile_w * overlap / 2))
                y1, x1 = min(h, y0 + tile_h), min(w, x0 + tile_w)

                tile = image[y0:y1, x0:x1]
                if tile.size == 0:
                    continue
                tile_up = cv2.resize(tile, None, fx=scale, fy=scale,
                                     interpolation=cv2.INTER_CUBIC)

                for det in self._parse(self.model(tile_up, conf=self.confidence, verbose=False)):
                    bx1, by1, bx2, by2 = det["bbox"]
                    det["bbox"] = [
                        int(bx1 / scale) + x0, int(by1 / scale) + y0,
                        int(bx2 / scale) + x0, int(by2 / scale) + y0,
                    ]
                    det["source"] = "tile"
                    found.append(det)

        return self._nms(found)

    @staticmethod
    def _enhance(image: np.ndarray) -> np.ndarray:
        """CLAHE on the L channel — boosts local contrast without colour shift."""
        lab = cv2.cvtColor(image, cv2.COLOR_BGR2LAB)
        l, a, b = cv2.split(lab)
        l = cv2.createCLAHE(clipLimit=3.0, tileGridSize=(8, 8)).apply(l)
        return cv2.cvtColor(cv2.merge((l, a, b)), cv2.COLOR_LAB2BGR)

    @staticmethod
    def _parse(results) -> List[dict]:
        out = []
        for result in results:
            for box in result.boxes:
                x1, y1, x2, y2 = map(int, box.xyxy[0])
                out.append({
                    "bbox": [x1, y1, x2, y2],
                    "confidence": round(float(box.conf[0]), 4),
                    "source": "full",
                })
        return out

    def _nms(self, detections: List[dict], iou_thresh: Optional[float] = None) -> List[dict]:
        if not detections:
            return []
        iou_thresh = config.IOU_THRESHOLD if iou_thresh is None else iou_thresh

        kept: List[dict] = []
        for det in sorted(detections, key=lambda d: d["confidence"], reverse=True):
            if all(self._iou(det["bbox"], k["bbox"]) <= iou_thresh for k in kept):
                kept.append(det)
        return kept

    @staticmethod
    def _iou(box1, box2) -> float:
        ax1, ay1, ax2, ay2 = box1
        bx1, by1, bx2, by2 = box2

        ix1, iy1 = max(ax1, bx1), max(ay1, by1)
        ix2, iy2 = min(ax2, bx2), min(ay2, by2)
        if ix2 <= ix1 or iy2 <= iy1:
            return 0.0

        inter = (ix2 - ix1) * (iy2 - iy1)
        union = (ax2 - ax1) * (ay2 - ay1) + (bx2 - bx1) * (by2 - by1) - inter
        return inter / union if union > 0 else 0.0
