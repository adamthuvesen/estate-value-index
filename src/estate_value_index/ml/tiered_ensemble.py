"""Support tiered ensemble inference for saved tiered models."""

from __future__ import annotations

import numpy as np
import pandas as pd

DEFAULT_INFERENCE_GATE_LOW_MAX = 5_000_000.0
DEFAULT_INFERENCE_GATE_HIGH_MIN = 10_000_000.0
MODEL_NAMES = ("global", "low", "mid", "high")


def prediction_tier_labels(
    predictions: np.ndarray | pd.Series,
    *,
    low_max: float = DEFAULT_INFERENCE_GATE_LOW_MAX,
    high_min: float = DEFAULT_INFERENCE_GATE_HIGH_MIN,
) -> np.ndarray:
    """Assign inference-safe low/mid/high gates from predicted price only."""
    values = np.asarray(predictions, dtype=float)
    labels = np.full(values.shape, "mid", dtype=object)
    finite = np.isfinite(values)
    labels[finite & (values < low_max)] = "low"
    labels[finite & (values >= high_min)] = "high"
    return labels


def apply_expert_blend(
    predictions: pd.DataFrame,
    weights: dict[str, float],
) -> np.ndarray:
    """Apply a convex expert blend."""
    _validate_weights(weights)
    missing = [name for name in weights if name not in predictions.columns]
    if missing:
        raise ValueError(f"Missing prediction columns: {', '.join(missing)}")

    blended = np.zeros(len(predictions), dtype=float)
    for name, weight in weights.items():
        blended += float(weight) * predictions[name].to_numpy(dtype=float)
    return np.clip(blended, 0, None)


def apply_gated_expert_blend(
    predictions: pd.DataFrame,
    gate_labels: np.ndarray | pd.Series,
    weights_by_gate: dict[str, dict[str, float]],
    *,
    fallback_weights: dict[str, float],
) -> np.ndarray:
    """Apply per-gate expert weights selected from OOF predictions."""
    labels = np.asarray(gate_labels, dtype=object)
    blended = apply_expert_blend(predictions, fallback_weights)

    for label, weights in weights_by_gate.items():
        mask = labels == label
        if mask.any():
            blended[mask] = apply_expert_blend(
                predictions.loc[mask].reset_index(drop=True),
                weights,
            )
    return blended


def prediction_frame(
    *,
    global_predictions: np.ndarray,
    tier_predictions: dict[str, np.ndarray],
) -> pd.DataFrame:
    frame = pd.DataFrame({"global": np.asarray(global_predictions, dtype=float)})
    for name in ("low", "mid", "high"):
        frame[name] = np.asarray(tier_predictions[name], dtype=float)
    return frame


def _validate_weights(weights: dict[str, float]) -> None:
    total = sum(float(value) for value in weights.values())
    if not np.isclose(total, 1.0):
        raise ValueError("Expert weights must sum to 1")
    if any(float(value) < 0.0 for value in weights.values()):
        raise ValueError("Expert weights must be non-negative")
