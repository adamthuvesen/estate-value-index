"""Production two-model training and inference.

The public serving contract has two model ids:

- ``no_list_price``: does not use the listing (asking) price.
- ``with_list_price``: uses the listing price when it is available.

Existing tiered joblib artifacts remain readable for rollback.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd

from estate_value_index.ml import create_optimized_features
from estate_value_index.ml.ask_price import mask_ask_price_signals
from estate_value_index.ml.constants import TRAINING_TEST_SIZE
from estate_value_index.ml.data_fingerprint import fingerprint_training_frame
from estate_value_index.ml.estimate_range_factors import compute_estimate_range_factors
from estate_value_index.ml.features.comparables import LAG, ComparableSales
from estate_value_index.ml.features.context import FeatureEngineeringContext
from estate_value_index.ml.market_normalized_target import (
    blend_market_predictions,
    build_market_index,
    denormalize_market_predictions,
)
from estate_value_index.ml.monthly import (
    MonthlyValuation,
    eligible_sales,
    monthly_features,
    recipe,
    route_features,
)
from estate_value_index.ml.residual_calibration import (
    apply_calibration_correction,
    build_calibration_features,
    prediction_metrics,
)
from estate_value_index.ml.tiered_ensemble import (
    DEFAULT_INFERENCE_GATE_HIGH_MIN,
    DEFAULT_INFERENCE_GATE_LOW_MAX,
    apply_gated_expert_blend,
    prediction_frame,
    prediction_tier_labels,
)
from estate_value_index.ml.training_workflow.data import load_training_dataframe
from estate_value_index.model_artifacts import (
    DEFAULT_MODEL_PREFIX,
    LISTING_MODEL_ID,
    NO_LIST_MODEL_ID,
    UNKNOWN_COMMIT,
    installed_package_version,
    production_artifact_names,
)
from estate_value_index.utils.approval import require_approval
from estate_value_index.utils.gcs import (
    is_gcs_enabled,
    upload_model_artifacts,
    write_sha256_sidecar,
)

DEFAULT_NO_LIST_FEATURE_SET = "no_list_price_v2"
DEFAULT_LISTING_FEATURE_SET = "with_list_price_v2"


DEFAULT_CALIBRATION_MAX_ABS = 1_000_000.0
DEFAULT_CALIBRATION_MAX_FRAC = 0.12
DEFAULT_CALIBRATION_MIN_PREDICTION = 8_000_000.0


@dataclass(frozen=True)
class ProductionModelSpec:
    model_id: str
    feature_set: str
    requires_listing_price: bool


@dataclass(frozen=True)
class ProductionTrainingResult:
    model: MonthlyValuation
    metrics: dict[str, Any]
    artifact_paths: dict[str, str]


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


def production_specs(
    *,
    no_list_feature_set: str = DEFAULT_NO_LIST_FEATURE_SET,
    listing_feature_set: str = DEFAULT_LISTING_FEATURE_SET,
) -> tuple[ProductionModelSpec, ProductionModelSpec]:
    specs = (
        ProductionModelSpec(
            model_id=NO_LIST_MODEL_ID,
            feature_set=no_list_feature_set,
            requires_listing_price=False,
        ),
        ProductionModelSpec(
            model_id=LISTING_MODEL_ID,
            feature_set=listing_feature_set,
            requires_listing_price=True,
        ),
    )
    for spec in specs:
        _validate_production_spec(spec)
    return specs


def _validate_production_spec(spec: ProductionModelSpec) -> None:
    if spec.requires_listing_price:
        if spec.model_id != LISTING_MODEL_ID or spec.feature_set != DEFAULT_LISTING_FEATURE_SET:
            raise ValueError(
                f"{spec.model_id} must include listing_price via {DEFAULT_LISTING_FEATURE_SET}"
            )
    elif spec.model_id != NO_LIST_MODEL_ID or spec.feature_set != DEFAULT_NO_LIST_FEATURE_SET:
        raise ValueError(
            f"{spec.model_id} cannot include asking-price signals. Use {DEFAULT_NO_LIST_FEATURE_SET}"
        )


def load_raw_training_frame(
    *,
    data_source: str,
    data_file: str | Path | None,
) -> pd.DataFrame:
    return load_training_dataframe(data_source=data_source, data_file=data_file)


def _require_upload_approval(approved: bool) -> None:
    if is_gcs_enabled():
        require_approval("upload model artifacts to GCS", approved)


def train_from_data_source(
    *,
    data_source: str,
    data_file: str | Path | None,
    model_dir: Path,
    model_prefix: str = DEFAULT_MODEL_PREFIX,
    no_list_feature_set: str = DEFAULT_NO_LIST_FEATURE_SET,
    listing_feature_set: str = DEFAULT_LISTING_FEATURE_SET,
    n_splits: int = 4,
    as_of: str | None = None,
    random_state: int | None = None,
    tune: bool = False,
    approved: bool = False,
    commit_sha: str = UNKNOWN_COMMIT,
) -> dict[str, ProductionTrainingResult]:
    """Load training rows from ``data_source`` and train both production models."""
    # Refuse before the data load; train_and_persist_production_models checks again for direct callers.
    _require_upload_approval(approved)
    specs = production_specs(
        no_list_feature_set=no_list_feature_set,
        listing_feature_set=listing_feature_set,
    )
    raw_frame = load_raw_training_frame(data_source=data_source, data_file=data_file)
    return train_and_persist_production_models(
        raw_frame=raw_frame,
        model_dir=model_dir,
        model_prefix=model_prefix,
        specs=specs,
        n_splits=n_splits,
        as_of=as_of,
        random_state=random_state,
        tune=tune,
        approved=approved,
        commit_sha=commit_sha,
    )


def train_and_persist_production_models(
    *,
    raw_frame: pd.DataFrame,
    model_dir: Path,
    model_prefix: str = DEFAULT_MODEL_PREFIX,
    specs: tuple[ProductionModelSpec, ...] | None = None,
    n_splits: int = 4,
    as_of: str | None = None,
    random_state: int | None = None,
    tune: bool = False,
    approved: bool = False,
    commit_sha: str = UNKNOWN_COMMIT,
) -> dict[str, ProductionTrainingResult]:
    """Run temporal evaluation, refit on all rows, and persist both models.

    With GCS enabled the artifacts are uploaded where serving reads them, so
    ``approved`` must be true. The check runs first so training time is not wasted.
    """
    _require_upload_approval(approved)
    resolved_specs = specs or production_specs()
    for spec in resolved_specs:
        _validate_production_spec(spec)

    # Retain n_splits for callers of the old OOF ensemble CLI.
    del n_splits
    origin = (
        pd.Timestamp(as_of)
        if as_of
        else pd.Timestamp.now(tz="Europe/Stockholm").tz_localize(None).normalize().replace(day=1)
    )
    sales = eligible_sales(raw_frame, origin)
    fingerprint = fingerprint_training_frame(sales).model_dump(mode="json")
    matrix = monthly_features(sales, with_ask=any(s.requires_listing_price for s in resolved_specs))
    evaluation_origin = _holdout_month(sales.loc[matrix.index])
    results: dict[str, ProductionTrainingResult] = {}

    for spec in resolved_specs:
        ask = spec.requires_listing_price
        features = route_features(matrix, with_ask=ask)
        dates = sales.loc[features.index, "sold_date"]
        train = features.loc[dates < evaluation_origin - LAG]
        test = sales.loc[features.index[dates >= evaluation_origin]]
        if train.empty or test.empty:
            raise ValueError(f"Insufficient training or evaluation sales for {spec.model_id}")
        params = recipe(ask, random_state)
        if tune:
            params = _tune(sales, train, spec, params)
        # One frozen snapshot for the entire holdout, including its comparable history.
        evaluation = MonthlyValuation.fit(
            spec.model_id,
            spec.feature_set,
            ComparableSales.before(sales, evaluation_origin, with_ask=ask),
            train,
            sales,
            params,
        )
        predictions = evaluation.predict(test)
        heldout = prediction_metrics(test.sold_price, predictions)
        model = MonthlyValuation.fit(
            spec.model_id,
            spec.feature_set,
            ComparableSales.before(sales, origin, with_ask=ask),
            features,
            sales,
            params,
        )
        metrics = _metrics_payload(
            model,
            heldout_metrics=heldout,
            calibration={"served": "uncalibrated"},
            estimate_range_factors=compute_estimate_range_factors(test, predictions),
            train_rows=len(train),
            test_rows=len(test),
            production_rows=len(features),
            test_start=str(test.sold_date.min().date()),
            test_end=str(test.sold_date.max().date()),
            lgbm_params=params,
            tuned=tune,
            data_fingerprint=fingerprint,
            commit_sha=commit_sha,
        )
        metrics["snapshot"] = model.snapshot.metadata()
        metrics["evaluation_snapshot"] = evaluation.snapshot.metadata()
        results[spec.model_id] = ProductionTrainingResult(model, metrics, {})

    # Finish both fits before writing any artifact.
    model_dir.mkdir(parents=True, exist_ok=True)
    for result in results.values():
        result.artifact_paths.update(
            persist_production_model(
                result.model,
                model_dir=model_dir,
                model_prefix=model_prefix,
                metrics=result.metrics,
                approved=approved,
            )
        )
    return results


def _holdout_month(rows: pd.DataFrame) -> pd.Timestamp:
    position = int(len(rows) * (1 - TRAINING_TEST_SIZE))
    return pd.Timestamp(rows.sold_date.iloc[position]).replace(day=1)


def _tune(
    sales: pd.DataFrame, features: pd.DataFrame, spec: ProductionModelSpec, params: dict[str, Any]
) -> dict[str, Any]:
    import optuna

    rows = sales.loc[features.index]
    origin = _holdout_month(rows)
    snapshot = ComparableSales.before(sales, origin, with_ask=spec.requires_listing_price)
    train = features.loc[rows.sold_date < origin - LAG]
    validation = rows.loc[rows.sold_date >= origin]

    def objective(trial: optuna.Trial) -> float:
        candidate = dict(
            params,
            num_leaves=trial.suggest_int("num_leaves", 15, 40),
            n_estimators=trial.suggest_int("n_estimators", 400, 1500),
            learning_rate=trial.suggest_float("learning_rate", 0.04, 0.15, log=True),
        )
        model = MonthlyValuation.fit(
            spec.model_id, spec.feature_set, snapshot, train, sales, candidate
        )
        return float(np.mean(abs(model.predict(validation) - validation.sold_price.to_numpy())))

    study = optuna.create_study(
        direction="minimize", sampler=optuna.samplers.TPESampler(seed=params["random_state"])
    )
    study.enqueue_trial(
        {key: params[key] for key in ("num_leaves", "n_estimators", "learning_rate")}
    )
    study.optimize(objective, n_trials=5)
    return params | study.best_params


def persist_production_model(
    model: MonthlyValuation,
    *,
    model_dir: Path,
    model_prefix: str,
    metrics: dict[str, Any],
    approved: bool = False,
) -> dict[str, str]:
    names = production_artifact_names(model.model_id, model_prefix)
    model_path = model_dir / names.model
    metrics_path = model_dir / names.metrics
    context_path = model_dir / names.context
    importance_path = model_dir / names.importance

    joblib.dump(model, model_path)
    sidecar_path = write_sha256_sidecar(model_path)
    metrics_path.write_text(json.dumps(metrics, indent=2, ensure_ascii=False), encoding="utf-8")
    context_path.write_text(
        json.dumps(model.snapshot.metadata(), indent=2, ensure_ascii=False),
        encoding="utf-8",
    )
    importance_path.write_text(
        json.dumps(_feature_importance_payload(model), indent=2, ensure_ascii=False),
        encoding="utf-8",
    )

    if is_gcs_enabled():
        upload_model_artifacts(model_dir, names.stem, approved=approved)

    return {
        "model": str(model_path),
        "model_sha256": str(sidecar_path),
        "metrics": str(metrics_path),
        "context": str(context_path),
        "importance": str(importance_path),
    }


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


def _metrics_payload(
    model: MonthlyValuation,
    *,
    heldout_metrics: dict[str, float],
    calibration: dict[str, Any],
    estimate_range_factors: dict[str, Any],
    train_rows: int,
    test_rows: int,
    production_rows: int,
    test_start: str,
    test_end: str,
    lgbm_params: dict[str, Any],
    tuned: bool,
    data_fingerprint: dict[str, Any],
    commit_sha: str,
) -> dict[str, Any]:
    return {
        "model_id": model.model_id,
        "package_version": installed_package_version(),
        "commit_sha": commit_sha,
        "data_fingerprint": data_fingerprint,
        "model_type": model.model_type,
        "feature_set": model.feature_set,
        "requires_listing_price": model.requires_listing_price,
        "served_prediction": calibration["served"],
        "mae": heldout_metrics["mae"],
        "rmse": heldout_metrics["rmse"],
        "mape": heldout_metrics["mape"],
        "median_ape": heldout_metrics["median_ape"],
        "within_10_pct": heldout_metrics["within_10_pct"],
        "within_20_pct": heldout_metrics["within_20_pct"],
        "features_used": model.estimator.feature_name_,
        "numeric_features": model.numeric_features,
        "categorical_features": model.categorical_features,
        "heldout": heldout_metrics,
        "calibration": calibration,
        "estimate_range_factors": estimate_range_factors,
        "n_train": train_rows,
        "n_test": test_rows,
        "production_n_train": production_rows,
        "test_start": test_start,
        "test_end": test_end,
        "training_parameters": {
            "source": "optuna" if tuned else "default",
            "lightgbm": lgbm_params,
        },
    }


def _feature_importance_payload(model: MonthlyValuation) -> dict[str, Any]:
    estimator = model.estimator
    values = estimator.feature_importances_
    total = max(float(np.sum(values)), 1.0)
    return {
        "base": {
            key: float(v / total) for key, v in zip(estimator.feature_name_, values, strict=True)
        }
    }
