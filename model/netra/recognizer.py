"""
recognizer.py — Plate text recognition with grammar-constrained decoding.

This is the research contribution of the Netra ANPR project, wired into the
DTU Rakshak edge service. Two decoding arms are available for every crop:

  repair  The deployed-baseline strategy: decode the recognizer freely, then
          repair the resulting string with `IndianPlateFormatter`. Whatever the
          recognizer threw away at the argmax is gone before repair ever runs.

  gcld    Grammar-Constrained Lattice Decoding: the PP-OCRv5 recognizer is
          driven directly for its full [T, C] CTC posterior grid, and a prefix
          beam search runs *inside* the weighted Indian-plate automaton:

              y* = argmax_{y in L(G)}  log P(y|x) + lambda_g * w_G(y)

          Because the search never leaves L(G), a character that was merely
          second-best at a grammar-critical position stays recoverable — the
          exact failure post-hoc repair cannot undo. Every returned string is
          a well-formed registration number by construction.

Test-time augmentation: each crop is decoded from three enhancement variants
and the N-best lists are fused under the same joint objective. Two-line (bike)
plates are handled by concatenating the top/bottom strip lattices along the
time axis, so the grammar spans the line break instead of stitching strings.
"""
import logging
import math
import os
from typing import List, Optional

import cv2
import numpy as np

from . import config
from .gcd.ctc_decoder import ctc_gcd_beam_search, ctc_greedy, merge_variant_nbest
from .gcd.paddle_lattice import GCD_CHARSET, PaddleRecLattice
from .gcd.plate_dfa import GrammarConfig, PlateDFA
from .indian_plate_formatter import IndianPlateFormatter

log = logging.getLogger(__name__)


# ── Preprocessing ────────────────────────────────────────────────────────────

def enhance_variants(bgr: np.ndarray) -> List[np.ndarray]:
    """
    The three TTA variants used by the benchmark: raw, CLAHE, gamma-boosted.

    Crops shorter than the recognizer's internal 48 px resize are cubically
    upscaled first — downsampling a ~20 px CCTV crop destroys stroke structure
    before any variant can help.
    """
    h, w = bgr.shape[:2]
    if h < 48:
        scale = max(48.0 / max(h, 1), 2.0)
        bgr = cv2.resize(bgr, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)

    variants = [bgr]

    lab = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB)
    l, a, b = cv2.split(lab)
    l = cv2.createCLAHE(clipLimit=3.0, tileGridSize=(8, 8)).apply(l)
    variants.append(cv2.cvtColor(cv2.merge((l, a, b)), cv2.COLOR_LAB2BGR))

    table = ((np.arange(256) / 255.0) ** 0.4 * 255).astype("uint8")
    variants.append(cv2.LUT(bgr, table))

    return variants


def greedy_confidence(log_probs: np.ndarray) -> float:
    """Confidence proxy: mean max-probability over emitted (non-blank) frames."""
    emitted = log_probs.argmax(axis=1) != 0
    if not emitted.any():
        return 0.0
    return float(np.exp(log_probs[emitted, :].max(axis=1)).mean())


# ── Recognizer ───────────────────────────────────────────────────────────────

class NetraRecognizer:
    """Grammar-constrained plate recognizer with a post-hoc-repair fallback."""

    def __init__(self, mode: str = None):
        self.mode = (mode or config.OCR_MODE).lower()
        if self.mode not in ("auto", "gcld", "repair"):
            raise ValueError(f"OCR_MODE must be auto|gcld|repair, got {self.mode!r}")

        self.formatter = IndianPlateFormatter()
        self.dfa = PlateDFA(GrammarConfig(strict_modern=config.STRICT_MODERN))

        self._lattice: Optional[PaddleRecLattice] = None   # lazy: gcld arm
        self._pipeline = None                              # lazy: repair arm

    # ── Lazy engine loading ──────────────────────────────────────────────────

    @property
    def lattice(self) -> PaddleRecLattice:
        if self._lattice is None:
            log.info("Loading PP-OCRv5 recognition lattice (GCLD arm)...")
            self._lattice = PaddleRecLattice()
            log.info("GCLD arm ready.")
        return self._lattice

    @property
    def pipeline(self):
        """Full PaddleOCR detect+recognize pipeline — used by the repair arm."""
        if self._pipeline is None:
            os.environ.setdefault("PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK", "True")
            from paddleocr import PaddleOCR
            log.info("Loading PaddleOCR pipeline (repair arm)...")
            # Document orientation / unwarping are meaningless on a plate crop
            # and cost ~10x the load time.
            self._pipeline = PaddleOCR(
                lang="en",
                use_doc_orientation_classify=False,
                use_doc_unwarping=False,
                use_textline_orientation=False,
            )
            log.info("Repair arm ready.")
        return self._pipeline

    def loaded_engines(self) -> dict:
        """Which OCR engines are resident right now — reported by /health."""
        return {"gcld": self._lattice is not None, "repair": self._pipeline is not None}

    def warmup(self) -> None:
        """Force-load the engines this mode needs, so the first scan isn't slow."""
        if self.mode in ("auto", "gcld"):
            _ = self.lattice
        if self.mode == "repair":
            _ = self.pipeline

    # ── Public API ───────────────────────────────────────────────────────────

    def read(self, crop_bgr: np.ndarray) -> dict:
        """
        Recognize one plate crop.

        Returns:
            {
              plate, valid, confidence, engine,
              greedy, repaired, gcld,          # the three arms, for comparison
              grammar_score, alternatives
            }
        """
        crop = cv2.copyMakeBorder(
            crop_bgr, config.CROP_PAD, config.CROP_PAD,
            config.CROP_PAD, config.CROP_PAD, cv2.BORDER_REPLICATE,
        )

        result = {
            "plate": "", "valid": False, "confidence": 0.0, "engine": None,
            "greedy": "", "repaired": "", "gcld": "",
            "grammar_score": None, "alternatives": [],
        }

        # ── Lattice arms: greedy baseline, post-hoc repair, and GCLD ────────
        if self.mode in ("auto", "gcld"):
            try:
                self._decode_lattice(crop, result)
            except Exception as exc:                       # engine/runtime failure
                log.error("GCLD arm failed: %s", exc)

        if result["gcld"]:
            result.update(plate=result["gcld"], valid=True, engine="gcld")
            return result

        # ── Fallback: full detect+recognize pipeline, then post-hoc repair ──
        # Reached when the grammar rejected every hypothesis, when the lattice
        # engine is unavailable, or when the operator pinned OCR_MODE=repair.
        if self.mode in ("auto", "repair"):
            try:
                self._decode_pipeline(crop, result)
            except Exception as exc:
                log.error("Repair arm failed: %s", exc)

        if result["repaired"]:
            compact = result["repaired"].replace(" ", "")
            result.update(
                plate=compact,
                valid=self.dfa.accepts(compact),
                engine="repair",
            )

        return result

    # ── Arms ─────────────────────────────────────────────────────────────────

    def _decode_lattice(self, crop: np.ndarray, result: dict) -> None:
        """All three arms off one set of lattices — they share the same forwards."""
        variants = enhance_variants(crop)
        lattices = [self._crop_lattice(v) for v in variants]
        if not lattices:
            return

        # Arm A — unconstrained argmax of the most confident variant. This is
        # what a conventional deployment would ship; kept for comparison.
        confidences = [greedy_confidence(lp) for lp in lattices]
        best_idx = int(np.argmax(confidences))
        result["greedy"] = ctc_greedy(lattices[best_idx], GCD_CHARSET, blank=0)
        result["confidence"] = round(float(confidences[best_idx]), 4)

        # Arm B — post-hoc string repair of arm A. Free: no extra inference.
        if result["greedy"]:
            result["repaired"] = self.formatter.validate_plate(result["greedy"])[1]

        # Arm C — grammar-constrained beam search per variant, N-bests fused
        # under the same joint objective.
        nbests = [
            ctc_gcd_beam_search(
                lp, GCD_CHARSET, blank=0, dfa=self.dfa,
                lambda_g=config.LAMBDA_G,
                beam_width=config.BEAM_WIDTH,
                nbest=config.NBEST,
            )
            for lp in lattices
        ]
        merged = merge_variant_nbest(nbests, dfa=self.dfa, lambda_g=config.LAMBDA_G)
        if not merged:
            return

        best = merged[0]
        result["gcld"] = best.text
        result["grammar_score"] = round(best.g_score, 4)
        result["confidence"] = self._posterior(best.am_score, len(lattices), best.text)
        result["alternatives"] = [
            {"plate": h.text,
             "confidence": self._posterior(h.am_score, len(lattices), h.text)}
            for h in merged[1:4]
        ]

    def _decode_pipeline(self, crop: np.ndarray, result: dict) -> None:
        """PaddleOCR detect+recognize over the TTA variants, then repair."""
        best_text, best_score = "", -1.0
        for variant in enhance_variants(crop):
            text, score = self._pipeline_read(variant)
            if text and score > best_score:
                best_text, best_score = text, score

        if not best_text:
            return

        result["greedy"] = best_text
        result["confidence"] = round(float(best_score), 4)
        result["repaired"] = self.formatter.validate_plate(best_text)[1]

    @staticmethod
    def _posterior(am_score: float, n_variants: int, text: str) -> float:
        """
        Fused acoustic log-score -> per-character posterior in [0, 1].

        `am_score` is the log of the summed per-variant sequence probability.
        Averaging over the variants and taking the geometric mean per character
        keeps the number comparable across plates of different lengths — the
        raw joint probability of a 10-character string underflows towards zero
        even for a confident read.
        """
        mean_log = am_score - math.log(max(1, n_variants))
        return round(min(1.0, math.exp(mean_log / max(1, len(text)))), 4)

    # ── Engine helpers ───────────────────────────────────────────────────────

    def _crop_lattice(self, bgr: np.ndarray) -> np.ndarray:
        """
        [T, C] log-posteriors for one crop.

        Two-line bike plates: the top and bottom strips are decoded separately
        and their lattices concatenated along the time axis, so the beam search
        sees one continuous registration number across the line break.
        """
        h, w = bgr.shape[:2]
        if w > 0 and h / w > config.BIKE_ASPECT_THRESHOLD:
            overlap = max(int(h * 0.25), 8)
            mid = h // 2
            top, _ = self.lattice.posteriors(bgr[: mid + overlap])
            bottom, _ = self.lattice.posteriors(bgr[max(0, mid - overlap):])
            return np.vstack([top, bottom])

        log_probs, _ = self.lattice.posteriors(bgr)
        return log_probs

    def _pipeline_read(self, image_bgr: np.ndarray):
        """Read every text line in a crop, in reading order. Returns (text, score)."""
        scored = []
        for res in self.pipeline.predict(image_bgr):
            texts = res.get("rec_texts") or []
            scores = res.get("rec_scores") or [1.0] * len(texts)
            polys = res.get("dt_polys")

            for idx, (text, score) in enumerate(zip(texts, scores)):
                clean = text.upper().strip()
                # Hologram / country emblem noise sits on every Indian plate.
                if clean in ("IND", "INDIA", "IN", "ONI", "ND", "INO") or score < 0.3:
                    continue
                if polys is not None and idx < len(polys):
                    y = min(p[1] for p in polys[idx])
                    x = min(p[0] for p in polys[idx])
                else:
                    y = x = idx
                scored.append((y, x, clean, float(score)))

        if not scored:
            return "", 0.0

        scored.sort(key=lambda e: (e[0], e[1]))            # top-to-bottom, left-to-right
        text = " ".join(e[2] for e in scored)
        confidence = sum(e[3] for e in scored) / len(scored)
        return text, confidence
