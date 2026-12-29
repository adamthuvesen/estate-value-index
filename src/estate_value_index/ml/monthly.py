"""One LightGBM per route. Each training month sees the same inputs as a frozen artifact."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd
from lightgbm import LGBMRegressor

from estate_value_index.ml.features.comparables import CATEGORIES, LAG, ComparableSales, number
from estate_value_index.ml.training import LGBMTrainer


def eligible_sales(raw: pd.DataFrame, origin: pd.Timestamp) -> pd.DataFrame:
    required = {
        "sold_date",
        "sold_price",
        "living_area",
        "latitude",
        "longitude",
        "area",
        "municipality",
    }
    if missing := required.difference(raw.columns):
        raise ValueError(f"Missing training columns: {sorted(missing)}")
    if origin != origin.normalize().replace(day=1):
        raise ValueError("Prediction origin must be a month start")
    df = raw.copy()
    df["sold_date"] = (
        pd.to_datetime(raw.sold_date, errors="coerce").dt.tz_localize(None).dt.normalize()
    )
    for col in ("sold_price", "living_area", "latitude", "longitude"):
        df[col] = number(raw, col)
    if "property_type" in df:
        df = df.loc[
            df.property_type.astype("string")
            .str.strip()
            .str.lower()
            .isin(["lägenhet", "apartment"])
        ].copy()
    if "listing_id" in df:
        df["_id"] = df.listing_id.astype(str)
        df = df.sort_values(["sold_date", "_id"])
        repeat = df.duplicated(["sold_date", "_id", "sold_price"])
        known = df.listing_id.notna() & df["_id"].str.strip().ne("")
        df = df.loc[~(known & repeat)].drop(columns="_id")
    else:
        df = df.sort_values("sold_date", kind="stable").drop_duplicates()
    if "address" in df:
        # Address is used only to collapse duplicate events, never to value a home.
        df["_addr"] = df.address.astype("string").fillna("").str.lower().str.split().str.join(" ")
        df["_municipality"] = df.municipality.astype("string").str.lower().str.strip()
        duplicate = df.duplicated(["sold_date", "_municipality", "_addr", "sold_price"])
        df = df.loc[~duplicate | df["_addr"].eq("")].drop(columns=["_addr", "_municipality"])
    # Collapse events before dropping incomplete geocodes to keep stable membership.
    df = df.loc[
        (df.sold_date < origin - LAG)
        & (df.sold_price > 0)
        & (df.living_area > 0)
        & df.latitude.between(58, 61)
        & df.longitude.between(16, 20)
    ].copy()
    if df.empty:
        raise ValueError("No eligible apartment sales before the cutoff")
    return df.reset_index(drop=True)


def monthly_features(sales: pd.DataFrame, *, with_ask: bool = True) -> pd.DataFrame:
    months = sales.sold_date.dt.to_period("M").dt.to_timestamp()
    start = months.min() + pd.DateOffset(months=6)
    batches = []
    for month, rows in sales.loc[months >= start].groupby(months, sort=True):
        history = ComparableSales.before(sales, pd.Timestamp(month), with_ask=with_ask)
        batches.append(history.transform(rows))
    if not batches:
        raise ValueError("Need sales after six months of comparable history")
    return pd.concat(batches)


def route_features(matrix: pd.DataFrame, *, with_ask: bool) -> pd.DataFrame:
    if with_ask:
        return matrix.loc[matrix.ask.notna()]
    return matrix.loc[:, ~matrix.columns.str.startswith("ask")]


def recipe(with_ask: bool, seed: int | None = None) -> dict[str, Any]:
    params = (
        {
            "objective": "fair",
            "fair_c": 0.09,
            "num_leaves": 26,
            "learning_rate": 0.055,
            "n_estimators": 520,
            "min_child_samples": 35,
            "reg_lambda": 5.0,
            "colsample_bytree": 0.83,
        }
        if with_ask
        else LGBMTrainer.DEFAULT_PARAMS.copy()
    )
    return dict(
        params,
        random_state=seed if seed is not None else (41 if with_ask else 42),
        deterministic=True,
        force_col_wise=True,
        verbosity=-1,
        n_jobs=2,
    )


def _encode(matrix: pd.DataFrame, categories: dict[str, list[str]]) -> pd.DataFrame:
    result = matrix.copy()
    for key, values in categories.items():
        result[key] = pd.Categorical(result[key], categories=values)
    return result


@dataclass(frozen=True)
class MonthlyValuation:
    model_id: str
    feature_set: str
    snapshot: ComparableSales
    categories: dict[str, list[str]]
    reference_index: float
    estimator: LGBMRegressor

    @property
    def model_type(self) -> str:
        return "lightgbm_ask_ratio" if self.requires_listing_price else "lightgbm_market_normalized"

    @property
    def requires_listing_price(self) -> bool:
        return self.snapshot.premiums is not None

    @property
    def numeric_features(self) -> list[str]:
        return [col for col in self.estimator.feature_name_ if col not in CATEGORIES]

    @property
    def categorical_features(self) -> list[str]:
        return list(CATEGORIES)

    @classmethod
    def fit(
        cls,
        model_id: str,
        feature_set: str,
        snapshot: ComparableSales,
        features: pd.DataFrame,
        sales: pd.DataFrame,
        params: dict[str, Any],
    ) -> MonthlyValuation:
        rows = sales.loc[features.index]
        if rows.empty or not (rows.sold_date < snapshot.origin - LAG).all():
            raise ValueError("Training requires eligible rows strictly before the snapshot cutoff")
        with_ask = snapshot.premiums is not None
        if with_ask != ("ask" in features) or (
            not with_ask and any(features.columns.str.startswith("ask"))
        ):
            raise ValueError("Features do not match asking-price route")
        categories = {key: features[key].dropna().unique().tolist() for key in CATEGORIES}
        x = _encode(features, categories)
        y = rows.sold_price.to_numpy(float)
        index = x.market_ppsqm_index.to_numpy()
        reference = float(np.median(index))
        target = np.log(y / x.ask.to_numpy()) if with_ask else np.log1p(y * reference / index)
        estimator = LGBMRegressor(**params)
        estimator.fit(x, target)
        return cls(model_id, feature_set, snapshot, categories, reference, estimator)

    def predict(self, frame: pd.DataFrame) -> np.ndarray:
        # Bound the n x 128 neighbor arrays for offline batch consumers.
        if len(frame) > 4096:
            return np.concatenate(
                [self.predict(frame.iloc[i : i + 4096]) for i in range(0, len(frame), 4096)]
            )
        if frame.empty:
            return np.empty(0)
        x = _encode(self.snapshot.transform(frame), self.categories)
        if self.requires_listing_price and x.ask.isna().any():
            raise ValueError("A positive listing_price is required")
        p = np.asarray(self.estimator.predict(x, validate_features=True))
        if self.requires_listing_price:
            return np.exp(p) * x.ask.to_numpy()
        return np.expm1(p) * (x.market_ppsqm_index.to_numpy() / self.reference_index)
