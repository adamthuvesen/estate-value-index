"""Support market normalized target inference for saved tiered models."""

from __future__ import annotations

import numpy as np
import pandas as pd

MARKET_INDEX_COLUMN = "market_ppsqm_index"


def denormalize_market_predictions(
    normalized_predictions: np.ndarray,
    market_index: pd.Series | np.ndarray,
    *,
    reference_index: float,
    fallback_predictions: np.ndarray,
) -> np.ndarray:
    """Convert market-normalized SEK predictions back to row-month SEK prices."""
    if not np.isfinite(reference_index) or reference_index <= 0:
        raise ValueError("reference_index must be a positive finite value")

    normalized = np.asarray(normalized_predictions, dtype=float)
    index_values = pd.to_numeric(pd.Series(market_index), errors="coerce").to_numpy(dtype=float)
    fallback = np.asarray(fallback_predictions, dtype=float)
    prices = normalized * index_values / reference_index
    valid = (
        np.isfinite(prices)
        & np.isfinite(normalized)
        & np.isfinite(index_values)
        & (index_values > 0)
    )
    return np.where(valid, np.clip(prices, 0, None), fallback)


def blend_market_predictions(
    base_predictions: np.ndarray,
    normalized_predictions: np.ndarray,
    *,
    normalized_weight: float,
) -> np.ndarray:
    """Blend base SEK predictions with market-normalized-target SEK predictions."""
    if not 0.0 <= normalized_weight <= 1.0:
        raise ValueError("normalized_weight must be between 0 and 1")
    base = np.asarray(base_predictions, dtype=float)
    normalized = np.asarray(normalized_predictions, dtype=float)
    return (1.0 - normalized_weight) * base + normalized_weight * normalized


def build_market_index(frame: pd.DataFrame) -> pd.Series:
    if MARKET_INDEX_COLUMN not in frame.columns:
        raise ValueError(f"{MARKET_INDEX_COLUMN} is required for market-normalized inference")
    return pd.to_numeric(frame[MARKET_INDEX_COLUMN], errors="coerce")
