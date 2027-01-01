"""Support residual calibration inference for saved tiered models."""

from __future__ import annotations

import numpy as np
import pandas as pd

CENTRAL_AREAS = frozenset({"ostermalm", "vasastan", "sodermalm", "kungsholmen"})
CALIBRATION_NUMERIC_FEATURES = [
    "base_prediction",
    "base_prediction_ppsqm",
    "living_area",
    "rooms",
    "floor",
    "micro_area_ppsqm_median",
    "micro_area_ppsqm_count",
    "h3_neighbor_ppsqm",
    "same_size_ppsqm_median",
    "same_size_ppsqm_count",
    "market_ppsqm_index",
    "market_ppsqm_index_change_3m",
    "market_sales_volume",
    "market_months_since_2020",
    "market_data_age_months",
    "is_central_area",
]
CALIBRATION_CATEGORICAL_FEATURES = ["area", "h3_res9", "micro_area_resolution_used"]


def build_calibration_features(
    frame: pd.DataFrame,
    base_predictions: np.ndarray | pd.Series,
) -> pd.DataFrame:
    """Create residual-calibrator inputs from engineered rows and base predictions."""
    features = pd.DataFrame(index=frame.index)
    predictions = pd.Series(np.asarray(base_predictions, dtype=float), index=frame.index)
    living_area = pd.to_numeric(frame["living_area"], errors="coerce").replace(0, np.nan)

    features["base_prediction"] = predictions
    features["base_prediction_ppsqm"] = predictions / living_area
    for column in CALIBRATION_NUMERIC_FEATURES:
        if column in {"base_prediction", "base_prediction_ppsqm", "is_central_area"}:
            continue
        if column in frame.columns:
            features[column] = pd.to_numeric(frame[column], errors="coerce")
        else:
            features[column] = np.nan

    area = (
        frame["area"].astype("string")
        if "area" in frame.columns
        else pd.Series(pd.NA, index=frame.index)
    )
    features["is_central_area"] = area.isin(CENTRAL_AREAS).astype(float)

    for column in CALIBRATION_CATEGORICAL_FEATURES:
        if column in frame.columns:
            features[column] = frame[column].astype("string").fillna("unknown")
        else:
            features[column] = "unknown"

    return features[CALIBRATION_NUMERIC_FEATURES + CALIBRATION_CATEGORICAL_FEATURES]


def apply_calibration_correction(
    base_predictions: np.ndarray,
    correction: np.ndarray,
    *,
    max_abs: float = 1_000_000.0,
    max_frac: float = 0.12,
    min_base_prediction: float = 0.0,
) -> np.ndarray:
    """Apply a clipped residual correction, keeping predictions non-negative.

    Each correction is limited to +/- ``max_abs`` SEK and to +/- ``max_frac`` of the
    base prediction, whichever is tighter, so calibration can never swing a
    prediction wildly. Corrections are only applied where the base prediction is at
    least ``min_base_prediction`` (the tiered model is already well-calibrated in the
    mid-market; the bias worth correcting sits in the high-end tail). The final
    prediction is floored at zero.
    """
    base = np.asarray(base_predictions, dtype=float)
    delta = np.asarray(correction, dtype=float)
    cap = np.minimum(float(max_abs), float(max_frac) * np.abs(base))
    clipped = np.clip(delta, -cap, cap)
    if min_base_prediction > 0:
        clipped = np.where(base >= float(min_base_prediction), clipped, 0.0)
    return np.clip(base + clipped, 0, None)
