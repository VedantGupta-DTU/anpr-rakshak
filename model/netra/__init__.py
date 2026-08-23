"""
netra — Netra ANPR engine for the DTU Rakshak edge service.

Detection and recognition modules ported from the Netra ANPR research
repository. The service layer (`ai_service.py`) never touches YOLO, PaddleOCR
or the decoder directly — it goes through `AnprPipeline`.
"""

from .pipeline import AnprPipeline, decode_image

__all__ = ["AnprPipeline", "decode_image"]
