"""
gcd — Grammar-Constrained Decoding for Indian registration plates.

Vendored from the Netra ANPR research repository. The decoder searches for

    y* = argmax_{y in L(G)}  log P(y | x) + lambda_g * w_G(y)

i.e. the recognizer's full CTC probability mass is searched *inside* the
weighted plate grammar L(G), instead of decoding freely and repairing the
string afterwards. Characters that are second-best at grammar-critical
positions therefore stay recoverable.

Public surface:
    PlateDFA, GrammarConfig      — the weighted plate automaton
    ctc_gcd_beam_search          — grammar-constrained CTC prefix beam search
    ctc_greedy                   — unconstrained argmax baseline
    merge_variant_nbest          — TTA fusion across preprocessing variants
    PaddleRecLattice, GCD_CHARSET— PP-OCRv5 per-timestep posteriors
"""

from .ctc_decoder import (
    Hypothesis,
    ctc_gcd_beam_search,
    ctc_greedy,
    merge_variant_nbest,
)
from .plate_dfa import GrammarConfig, PlateDFA

__all__ = [
    "Hypothesis",
    "ctc_gcd_beam_search",
    "ctc_greedy",
    "merge_variant_nbest",
    "GrammarConfig",
    "PlateDFA",
]
