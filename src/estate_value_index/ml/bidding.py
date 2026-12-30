"""Sale price conditional on the advertised ask and a forward independent valuation."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd
from lightgbm import LGBMRegressor
from scipy.spatial import cKDTree

from estate_value_index.ml.features.comparables import LAG, asking_prices, meters
from estate_value_index.ml.physical import base_features


def bid_params() -> dict[str, Any]:
    return {
        "objective": "fair",
        "fair_c": 0.09,
        "num_leaves": 26,
        "learning_rate": 0.055,
        "n_estimators": 520,
        "min_child_samples": 35,
        "reg_lambda": 5.0,
        "colsample_bytree": 0.83,
        "random_state": 41,
        "deterministic": True,
        "force_col_wise": True,
        "verbosity": -1,
        "n_jobs": 2,
    }


def _matrix(features: pd.DataFrame, independent: np.ndarray) -> pd.DataFrame:
    """The independent price is always the raw estimate, before market adjustments."""
    ask = features.ask
    if not (ask > 0).all() or not np.isfinite(ask).all():
        raise ValueError("A positive listing_price is required")
    if (
        independent.shape != (len(features),)
        or not (np.isfinite(independent) & (independent > 0)).all()
    ):
        raise ValueError("Expected one positive independent forecast per bid")

    x = base_features(features)
    x["relative"] = np.log(ask.to_numpy() / independent)
    x["ask"] = np.log(ask.clip(lower=1e-6))
    x["askm"] = np.log(features.ask_m2.clip(lower=1e-6))
    x["premium"] = np.log(features.ask_premium.clip(lower=1e-6))
    x["ask_ratio"] = np.log(features.ask_ratio.clip(lower=1e-6))
    x["round"] = (ask % 100_000 == 0).astype(float)
    x["half"] = (ask % 100_000 == 50_000).astype(float)
    x["ninefive"] = (ask % 100_000 == 95_000).astype(float)
    x["round25"] = (ask % 25_000 == 0).astype(float)
    x["round5"] = (ask % 5_000 == 0).astype(float)
    x["tomillion"] = (-ask) % 1_000_000
    return x.replace([np.inf, -np.inf], np.nan)


@dataclass(frozen=True)
class _NearbyAsks:
    """An as-of snapshot containing only location, size and advertised prices."""

    tree: cKDTree
    sizes: np.ndarray
    asks: np.ndarray

    @classmethod
    def before(cls, history: pd.DataFrame, cutoff: pd.Timestamp) -> _NearbyAsks:
        recent = history.loc[
            history.sold_date.between(cutoff - pd.Timedelta(days=180), cutoff, inclusive="left")
        ]
        return cls(
            cKDTree(meters(recent)),
            recent.living_area.to_numpy(float),
            recent.ask.to_numpy(float),
        )

    def comparisons(self, rows: pd.DataFrame) -> np.ndarray:
        """Local asking-price distribution near round-million thresholds."""
        points = meters(rows)
        valid = np.flatnonzero(np.isfinite(points).all(axis=1))
        groups = self.tree.query_ball_point(points[valid], 2_000)
        # Without a known point, use the same zero support as an empty neighborhood.
        result = np.zeros((len(rows), 9))
        sizes = rows.living_area.to_numpy()
        asking = rows.ask.to_numpy()
        for i, indices in zip(valid, groups, strict=True):
            area, ask = sizes[i], asking[i]
            prices = self.asks[indices]
            similar = (np.abs(np.log(self.sizes[indices] / area)) <= 0.35) & (
                np.abs(np.log(prices / ask)) <= 0.22
            )
            other = prices[similar]
            n = len(other)
            million = (ask + 500_000) // 1_000_000 * 1_000_000
            under = (other >= million - 50_000) & (other < million)
            # Shrink all four proportions to zero for sparse neighbourhoods.
            denom = n + 15.0
            result[i, 0] = np.log1p(n)
            result[i, 1:5] = (
                (other == ask).sum() / denom,
                (abs(other - ask) <= 50_000).sum() / denom,
                under.sum() / denom,
                (other > ask).sum() / denom - (other < ask).sum() / denom,
            )
            result[i, 5:] = result[i, 1:5] * (million - 50_000 <= ask < million)
        return result


def _calibration_features(
    ask: pd.Series, independent: np.ndarray, bid: np.ndarray, nearby: np.ndarray
) -> pd.DataFrame:
    """Price endings interact with both the seller's discount and predicted premium."""
    discount = np.log(independent / ask).clip(-0.2, 0.3) / 0.1
    premium = np.log(bid / ask).clip(-0.1, 0.25) / 0.1
    columns = []
    for step in (1_000_000, 500_000, 100_000):
        distance = (ask + step * 0.5) % step - step * 0.5
        band = 0.05 * step
        for flag in (distance.between(-band, -1), distance == 0, distance.between(1, band)):
            columns.extend((flag.astype(float), discount * flag, premium * flag))
        columns.append(np.exp(-abs(distance) / band))
    return pd.DataFrame(np.column_stack([*columns, nearby]), index=ask.index)


@dataclass(frozen=True)
class _Calibration:
    nearby: _NearbyAsks
    center: np.ndarray
    scale: np.ndarray
    coefficients: np.ndarray

    @classmethod
    def fit(
        cls,
        sales: pd.DataFrame,
        independent: pd.Series,
        bids: pd.Series,
        cutoff: pd.Timestamp,
        lag: pd.Timedelta,
    ) -> _Calibration | None:
        history = (
            sales.loc[:, ["sold_date", "latitude", "longitude", "living_area"]]
            .assign(ask=asking_prices(sales))
            .dropna(subset=["ask"])
        )
        rows = history.loc[bids.loc[history.index].notna()]
        if len(rows) < 2:
            return None
        raw = bids.loc[rows.index].to_numpy(float)
        anchors = independent.loc[rows.index].to_numpy(float)
        if not (np.isfinite(raw) & (raw > 0) & np.isfinite(anchors) & (anchors > 0)).all():
            raise ValueError("Calibration requires positive forward prices")
        # Each earlier forecast must see its own historical comparables.
        months = rows.sold_date.dt.to_period("M").dt.to_timestamp()
        nearby = np.empty((len(rows), 9))
        for month, indices in rows.groupby(months).indices.items():
            prior = _NearbyAsks.before(history, pd.Timestamp(month) - lag)
            nearby[indices] = prior.comparisons(rows.iloc[indices])

        x = _calibration_features(rows.ask, anchors, raw, nearby)
        error = np.log(sales.sold_price.loc[rows.index] / raw).clip(-0.3, 0.3)
        # Learn relative pricing effects without carrying past market moves forward.
        target = (error - error.groupby(months).transform("median")).to_numpy()
        center = x.mean().to_numpy()
        scale = x.std().clip(lower=0.05).to_numpy()
        design = np.clip((x.to_numpy() - center) / scale, -4, 4)
        beta = np.zeros(design.shape[1])
        penalty = 1_000 * np.eye(len(beta))
        # Four iteratively reweighted ridge steps limit the influence of extreme sales.
        for _ in range(4):
            weights = 1 / np.sqrt(1 + ((target - design @ beta) / 0.035) ** 2)
            beta = np.linalg.solve(
                (design.T * weights) @ design + penalty, design.T @ (target * weights)
            )
        return cls(_NearbyAsks.before(history, cutoff), center, scale, beta)

    def adjust(self, rows: pd.DataFrame, independent: np.ndarray, bid: np.ndarray) -> np.ndarray:
        x = _calibration_features(rows.ask, independent, bid, self.nearby.comparisons(rows))
        design = np.clip((x.to_numpy() - self.center) / self.scale, -4, 4)
        return bid * np.exp(np.clip(design @ self.coefficients, -0.04, 0.04))


@dataclass(frozen=True)
class BidPrice:
    """One log sale-to-ask tree and a bounded correction fitted to earlier raw errors."""

    estimator: LGBMRegressor
    calibration: _Calibration | None

    @classmethod
    def fit(
        cls,
        sales: pd.DataFrame,
        features: pd.DataFrame,
        independent: pd.Series,
        bids: pd.Series,
        *,
        origin: pd.Timestamp,
        lag: pd.Timedelta | None = None,
        calibrated: bool = True,
        params: dict[str, Any] | None = None,
    ) -> BidPrice:
        """Fit one month. Both historical price series must be raw forward forecasts."""
        lag = LAG if lag is None else lag
        if origin != origin.normalize().replace(day=1) or lag < pd.Timedelta(0):
            raise ValueError("Expected a month start and nonnegative availability lag")
        if not (
            sales.index.is_unique
            and independent.index.equals(sales.index)
            and bids.index.equals(sales.index)
            and features.index.is_unique
        ):
            raise ValueError("Sales and historical prices must have matching unique indices")
        cutoff = origin - lag
        eligible = sales.loc[sales.sold_date < cutoff]
        if features.empty or not features.index.isin(eligible.index).all():
            raise ValueError("Bid training rows must precede the snapshot cutoff")
        rows = eligible.loc[features.index]
        if not np.array_equal(asking_prices(rows), features.ask):
            raise ValueError("Bid features must match the historical listing prices")
        x = _matrix(features, independent.loc[features.index].to_numpy(float))
        target = np.log(rows.sold_price.to_numpy(float) / features.ask.to_numpy(float))
        estimator = LGBMRegressor(**(bid_params() if params is None else params))
        estimator.fit(x, target)
        calibration = (
            _Calibration.fit(eligible, independent, bids, cutoff, lag) if calibrated else None
        )
        return cls(estimator, calibration)

    def predict(
        self,
        frame: pd.DataFrame,
        features: pd.DataFrame,
        independent: np.ndarray,
        *,
        calibrated: bool = True,
    ) -> np.ndarray:
        if not frame.index.equals(features.index):
            raise ValueError("Bid inputs must have matching indices")
        if frame.empty:
            return np.empty(0)
        x = _matrix(features, independent)
        result = features.ask.to_numpy(float) * np.exp(
            np.asarray(self.estimator.predict(x, validate_features=True))
        )
        if calibrated and self.calibration is not None:
            result = self.calibration.adjust(features, independent, result)
        return result
