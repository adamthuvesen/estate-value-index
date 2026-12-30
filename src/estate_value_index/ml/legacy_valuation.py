"""Read the old price-tiered artifacts for rollback. New training never calls this module."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd

from estate_value_index.ml import create_optimized_features
from estate_value_index.ml.ask_price import mask_ask_price_signals
from estate_value_index.ml.features.context import FeatureEngineeringContext
from estate_value_index.ml.market_normalized_target import (
    blend_market_predictions,
    build_market_index,
    denormalize_market_predictions,
)
from estate_value_index.ml.residual_calibration import (
    apply_calibration_correction,
    build_calibration_features,
)
from estate_value_index.ml.tiered_ensemble import (
    DEFAULT_INFERENCE_GATE_HIGH_MIN,
    DEFAULT_INFERENCE_GATE_LOW_MAX,
    apply_gated_expert_blend,
    prediction_frame,
    prediction_tier_labels,
)
from estate_value_index.model_artifacts import NO_LIST_MODEL_ID

DEFAULT_CALIBRATION_MAX_ABS = 1_000_000.0
DEFAULT_CALIBRATION_MAX_FRAC = 0.12
DEFAULT_CALIBRATION_MIN_PREDICTION = 8_000_000.0


@dataclass
class TieredProductionModel:
    """Serializable price-tiered gated-ensemble production model."""

    model_id: str
    feature_set: str
    requires_listing_price: bool
    numeric_features: list[str]
    categorical_features: list[str]
    context: FeatureEngineeringContext
    base_model: Any
    normalized_model: Any
    tier_models: dict[str, Any | None]
    reference_index: float
    market_blend_weight: float
    overall_weights: dict[str, float]
    gated_weights_by_gate: dict[str, dict[str, float]]
    fallback_weights: dict[str, float]
    gate_low_max: float = DEFAULT_INFERENCE_GATE_LOW_MAX
    gate_high_min: float = DEFAULT_INFERENCE_GATE_HIGH_MIN
    residual_calibrator: Any | None = None
    calibration_max_abs: float = DEFAULT_CALIBRATION_MAX_ABS
    calibration_max_frac: float = DEFAULT_CALIBRATION_MAX_FRAC
    calibration_min_prediction: float = DEFAULT_CALIBRATION_MIN_PREDICTION

    @property
    def model_type(self) -> str:
        return "price_tiered_ensemble"

    def predict(self, X_raw: pd.DataFrame, *, apply_calibration: bool = True) -> np.ndarray:
        raw = _prepare_raw_for_model(X_raw, requires_listing_price=self.requires_listing_price)
        engineered = create_optimized_features(raw, context=self.context)
        X = _feature_matrix(
            engineered,
            self.numeric_features,
            self.categorical_features,
            self.context,
        )

        base_predictions = np.expm1(self.base_model.predict(X))
        market_index = build_market_index(engineered)
        normalized_predictions = _predict_market_model(
            self.normalized_model,
            X,
            market_index,
            reference_index=self.reference_index,
            fallback_predictions=base_predictions,
        )
        global_predictions = blend_market_predictions(
            base_predictions,
            normalized_predictions,
            normalized_weight=self.market_blend_weight,
        )

        tier_predictions = {}
        for name, model in self.tier_models.items():
            if model is None:
                tier_predictions[name] = normalized_predictions
            else:
                tier_predictions[name] = _predict_market_model(
                    model,
                    X,
                    market_index,
                    reference_index=self.reference_index,
                    fallback_predictions=normalized_predictions,
                )

        expert_predictions = prediction_frame(
            global_predictions=global_predictions,
            tier_predictions=tier_predictions,
        )
        gate = prediction_tier_labels(
            global_predictions,
            low_max=self.gate_low_max,
            high_min=self.gate_high_min,
        )
        gated_predictions = apply_gated_expert_blend(
            expert_predictions,
            gate,
            self.gated_weights_by_gate,
            fallback_weights=self.fallback_weights,
        )
        if apply_calibration:
            return self._apply_calibration(engineered, gated_predictions)
        return gated_predictions

    def _apply_calibration(
        self,
        engineered: pd.DataFrame,
        gated_predictions: np.ndarray,
    ) -> np.ndarray:
        if self.residual_calibrator is None or self.model_id != NO_LIST_MODEL_ID:
            return gated_predictions
        correction = self.residual_calibrator.predict(
            build_calibration_features(engineered, gated_predictions)
        )
        return apply_calibration_correction(
            gated_predictions,
            correction,
            max_abs=self.calibration_max_abs,
            max_frac=self.calibration_max_frac,
            min_base_prediction=self.calibration_min_prediction,
        )


def _prepare_raw_for_model(
    raw_frame: pd.DataFrame, *, requires_listing_price: bool
) -> pd.DataFrame:
    raw = raw_frame.copy()
    if not requires_listing_price:
        raw = mask_ask_price_signals(raw)
    return raw


def _feature_matrix(
    engineered: pd.DataFrame,
    numeric_features: list[str],
    categorical_features: list[str],
    context: FeatureEngineeringContext,
) -> pd.DataFrame:
    X = pd.DataFrame(index=engineered.index)

    for column in numeric_features:
        values = engineered[column] if column in engineered.columns else np.nan
        X[column] = pd.to_numeric(values, errors="coerce")
        fill_value = context.numeric_fill_values.get(column)
        X[column] = X[column].fillna(0 if fill_value is None or pd.isna(fill_value) else fill_value)

    for column in categorical_features:
        values = engineered[column] if column in engineered.columns else "unknown"
        X[column] = values
        fill_value = context.categorical_fill_values.get(column, "unknown") or "unknown"
        X[column] = X[column].fillna(fill_value).astype("category")

    return X


def _predict_market_model(
    model: Any,
    X: pd.DataFrame,
    market_index: pd.Series,
    *,
    reference_index: float,
    fallback_predictions: np.ndarray,
) -> np.ndarray:
    normalized_predictions = np.expm1(model.predict(X))
    return denormalize_market_predictions(
        normalized_predictions,
        market_index,
        reference_index=reference_index,
        fallback_predictions=fallback_predictions,
    )
