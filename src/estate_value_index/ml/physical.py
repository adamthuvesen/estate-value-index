"""Estimate SEK from property characteristics and mature comparable sales alone."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd
from lightgbm import LGBMRegressor
from scipy.spatial import cKDTree

from estate_value_index.ml.features.comparables import (
    LAG,
    ComparableSales,
    coordinates,
    neighbor_weights,
    properties,
    weighted_mean,
    weighted_median,
)
from estate_value_index.ml.features.market import load_sales_index


def physical_params() -> dict[str, Any]:
    return {
        "objective": "regression",
        "n_jobs": 2,
        "num_leaves": 28,
        "min_child_samples": 35,
        "n_estimators": 510,
        "learning_rate": 0.048,
        "colsample_bytree": 0.8,
        "reg_lambda": 4.0,
        "verbosity": -1,
        "random_state": 42,
        "deterministic": True,
        "force_col_wise": True,
    }


def _log(x: pd.Series) -> pd.Series:
    return pd.Series(np.log(x.clip(lower=1e-6).to_numpy()), index=x.index)


def base_features(q: pd.DataFrame) -> pd.DataFrame:
    """The common numerical inputs in model order. Only explicitly named fields enter."""
    z = q[
        [
            "living_area",
            "rooms",
            "fee_m2",
            "sqm_room",
            "floor",
            "construction_year",
            "elevator",
            "balcony",
            "latitude",
            "longitude",
            "season_cos",
            "season_sin",
            "diff_fee_m2",
            "diff_floor",
            "diff_construction_year",
            "diff_rooms",
            "market_ppsqm_index_change_3m",
            "local_mad",
            "effective_n",
            "comp_age",
            "comp_size_ratio",
        ]
    ].copy()
    for col in ("floor", "construction_year", "fee_m2", "elevator", "balcony"):
        z[col + "_na"] = z[col].isna().astype(float)
    z["city"] = q.municipality.eq("Stockholm").astype(float)
    z["ground"] = (q.floor <= 0).astype(float)
    z["walkup"] = q.floor.clip(0, 8) * (1 - q.elevator)
    z["prewar"] = (q.construction_year < 1935).astype(float)
    z["new"] = (q.construction_year >= 1995).astype(float)
    z["nearest"] = np.log1p(q.nearest_m)
    z["logarea"] = _log(q.living_area)
    z["n"] = np.log1p(q.h3_n)
    z["unit"] = _log(q.local_m2)
    for col in (
        "same_size_ppsqm_median",
        "h3_m2",
        "area_m2",
        "recent_local",
        "local_mean",
        "h3_neighbor_ppsqm",
    ):
        z[col] = _log(q[col]) - z.unit
    z["area_move"] = _log(q.area_90) - _log(q.area_365)
    return z.replace([np.inf, -np.inf], np.nan)


def _basis(x: pd.DataFrame) -> np.ndarray:
    """Broad size, fee and age effects used to put comparable homes on equal terms."""
    area = np.log(x.living_area.to_numpy() / 60)
    fee = x.fee_m2.fillna(52).clip(10, 125).to_numpy() / 50
    floor = x.floor.fillna(2).clip(-1, 15).to_numpy()
    year = x.construction_year.fillna(1960).to_numpy()
    return np.column_stack(
        [
            area,
            area**2,
            np.maximum(area, 0),
            np.maximum(-area - 0.4, 0),
            fee,
            floor < 1,
            floor / 5,
            year < 1930,
            year >= 2000,
            (year > 1950) & (year < 1985),
            x.rooms.fillna(2).clip(1, 7) / 3,
            x.fee_m2.isna(),
            x.construction_year.isna(),
            x.floor.isna(),
        ]
    )


@dataclass(frozen=True)
class _History:
    """Freeze both local searches and the within-cell price adjustment at fit time."""

    homes: pd.DataFrame
    neighbors: cKDTree
    sites: cKDTree
    coefficients: np.ndarray

    @classmethod
    def before(cls, sales: pd.DataFrame, snapshot: ComparableSales) -> _History:
        past = sales.loc[sales.sold_date < snapshot.origin - LAG]
        homes = snapshot.history.copy()
        p = properties(past)
        if len(past) != len(homes) or not np.array_equal(coordinates(p), snapshot.tree.data):
            raise ValueError(
                "Sales history and comparable snapshot must have identical rows in order"
            )
        homes[["balcony", "elevator"]] = p[["balcony", "elevator"]].to_numpy()
        index = (
            load_sales_index()
            .set_index("market_month")
            .market_ppsqm_index.loc[: snapshot.market_month]
        )
        months = (
            past.sold_date.dt.to_period("M").dt.to_timestamp().clip(upper=snapshot.market_month)
        )
        prices = homes.pp.to_numpy() * index.iloc[-1] / months.map(index).to_numpy()
        if not (np.isfinite(prices) & (prices > 0)).all():
            raise ValueError("Each historical sale needs a positive monthly price index")

        # Center within small H3 cells so expensive districts do not set the value of a lift or room.
        x = _basis(homes)
        log_price = np.log(prices)
        data = pd.DataFrame(np.column_stack([x, log_price]))
        centered = (data - data.groupby(homes.h3_res10).transform("mean")).to_numpy()
        design, target = centered[:, :-1], centered[:, -1]
        coef = np.linalg.solve(design.T @ design + 9 * np.eye(design.shape[1]), design.T @ target)
        homes["indexed_price"] = prices
        homes["residual"] = log_price - x @ coef
        return cls(homes, snapshot.tree, cKDTree(snapshot.tree.data[:, :2]), coef)


def _site_inputs(h: pd.DataFrame, q: pd.DataFrame, j: np.ndarray, near: np.ndarray) -> pd.DataFrame:
    """An 8 m radius is a site proxy, never proof of a shared building or unit."""

    def mean(values: np.ndarray, mask: np.ndarray) -> np.ndarray:
        count = mask.sum(1)
        return np.divide(
            np.where(mask, values, 0.0).sum(1), count, out=np.full(len(q), np.nan), where=count > 0
        )

    floor = h.floor.to_numpy()[j]
    f = q.floor.to_numpy()[:, None]
    valid = near & np.isfinite(floor) & (floor >= -1) & (floor <= 30)
    top = np.where(valid, floor, -np.inf).max(1)
    top[~np.isfinite(top)] = np.nan
    gap = f[:, 0] - top
    z = pd.DataFrame(index=q.index)
    z["site_n"] = np.log1p(near.sum(1))
    z["floor_n"] = np.log1p(valid.sum(1))
    z["floor_high"] = top
    z["floor_gap"] = gap
    z["floor_rank"] = np.where(
        np.isfinite(f[:, 0]), mean((floor < f) + 0.5 * (floor == f), valid), np.nan
    )
    z["top_report"] = np.where(
        (valid.sum(1) >= 3) & np.isfinite(gap), (gap >= 0).astype(float), np.nan
    )
    z["height_rel"] = f[:, 0] / np.maximum(top, 1)
    for col in ("balcony", "elevator"):
        z[col + "_share"] = mean(h[col].fillna(0.0).to_numpy()[j], near)
        z[col + "_contrast"] = q[col].fillna(0.0) - z[col + "_share"]
    area = h.living_area.to_numpy()[j]
    size = np.abs(np.log(area / q.living_area.to_numpy()[:, None]))
    z["same_size"] = np.log1p((near & (size < 0.02)).sum(1))
    z["size_gap"] = q.living_area.to_numpy() - mean(area, near)
    for col in ("fee_m2", "rooms", "construction_year"):
        x = h[col].to_numpy()[j]
        mask = near & np.isfinite(x)
        qty = q[col].to_numpy()
        med = weighted_median(np.where(mask, x, 0.0), mask * np.exp(-size / 0.3))
        z[col + "_relative"] = np.where(mask.any(1), qty - med, np.nan)
        z[col + "_similar"] = mean(np.abs(x - qty[:, None]), mask)
    return z


def _fill(
    h: pd.DataFrame, q: pd.DataFrame, j: np.ndarray, distance: np.ndarray, *, predict: bool
) -> pd.DataFrame:
    """Fill absent fees and years. At inference shrink observed fees halfway to local estimates."""
    gap = np.abs(np.log(q.living_area.to_numpy()[:, None] / h.living_area.to_numpy()[j]))
    age = h.age.to_numpy()[j]
    weight = (
        np.exp(-distance / 35 - gap / 0.4 - age / 540)
        * (1 + 10 * (distance <= 12))
        * (distance <= 250)
    )
    quality = pd.DataFrame(index=q.index)
    for col in ("construction_year", "fee_m2"):
        values = h[col].to_numpy()[j]
        valid = np.isfinite(values) & (values > 0)
        w = weight * valid
        total = w.sum(1)
        supported = total > 1e-8
        est = weighted_median(np.where(valid, values, 0.0), np.where(supported[:, None], w, 1.0))
        observed = q[col].to_numpy()
        known = np.isfinite(observed) & (observed > 0)
        if col == "construction_year":
            q[col] = np.where(supported & ~known, est, observed)
            continue
        near = valid & (distance <= 12)
        spread = (np.where(valid, abs(values - est[:, None]), 0.0) * w).sum(1) / np.maximum(
            total, 1e-8
        )
        recent = (near & (age <= 365)).any(1)
        strong = (near.sum(1) >= 2) & (spread <= 6)
        quality["fee_group"] = np.where(
            ~supported, 0, np.where(~near.any(1), 1, 2 + 2 * recent + strong)
        )
        quality["fee_known"] = known
        quality["fee_error"] = np.where(known & supported, abs(observed - est), np.nan)
        # Keep the arithmetic in monthly SEK before dividing, as with observed fees.
        area = q.living_area.to_numpy()
        estimate = est * area
        fee = q.monthly_fee.to_numpy()
        replacement = (
            np.where(known, (fee + estimate) / 2, estimate)
            if predict
            else np.where(known, fee, estimate)
        )
        q[col] = np.where(supported, replacement, fee) / area
    return quality


def _expand(history: _History, features: pd.DataFrame, *, predict: bool) -> pd.DataFrame:
    h = history.homes
    q = features.copy()
    missing = (q.latitude.isna() | q.longitude.isna()).to_numpy()
    search = q
    if missing.any():
        search = q.copy()
        for col in ("latitude", "longitude"):
            centroid = q.area.map(h.groupby("area")[col].median()).fillna(h[col].median())
            search.loc[missing, col] = centroid[missing]
    points = coordinates(search)
    dist, site = history.sites.query(points[:, :2], k=min(len(h), 64), workers=1)
    dist, site = dist.reshape(len(q), -1), site.reshape(len(q), -1)
    dist[missing] = np.inf  # A centroid provides no evidence about the subject's building.
    quality = _fill(h, q, site, dist, predict=predict)

    _, j = history.neighbors.query(points, k=min(len(h), 128), workers=1)
    j = j.reshape(len(q), -1)
    offsets = history.neighbors.data[j, :2] - points[:, None, :2]
    distance = np.hypot(offsets[:, :, 0], offsets[:, :, 1])
    age = h.age.to_numpy()[j]
    gap = abs(np.log(h.living_area.to_numpy()[j] / q.living_area.to_numpy()[:, None]))
    weights = neighbor_weights(distance, gap, age, (distance < 8) & ~missing[:, None])
    for col in ("fee_m2", "construction_year"):
        values = h[col].to_numpy()[j]
        valid = weights * np.isfinite(values)
        q["diff_" + col] = q[col] - np.where(
            valid.sum(1) > 0, weighted_mean(np.nan_to_num(values), valid), np.nan
        )

    # Robustly combine local price residuals with recency- and size-matched site residuals.
    d = np.linalg.norm(offsets, axis=2)
    w = np.exp(-d / 105 - gap / 0.48 - age / 590)
    w /= np.maximum(w.max(1, keepdims=True), np.finfo(float).tiny)
    residual = h.residual.to_numpy()[j]
    median = weighted_median(residual, w)
    local = weighted_mean(np.clip(residual, median[:, None] - 0.18, median[:, None] + 0.18), w)
    same = (d < 8) & ~missing[:, None]
    same_w = same * np.exp(-gap / 0.48 - age / 880)
    n = same_w.sum(1)
    building = (np.clip(residual, median[:, None] - 0.35, median[:, None] + 0.35) * same_w).sum(1)
    corrected = (building + 1.8 * local) / (1.8 + n)
    adjust = _basis(q) @ history.coefficients
    rate = np.exp(corrected + adjust)
    anchor = rate * q.living_area

    z = base_features(q)
    z["build"] = np.log1p(n)
    z["disp"] = weighted_median(abs(residual - median[:, None]), w)
    z["adjust"] = adjust
    z["premium"] = corrected - local
    z["rate"] = np.log(rate.clip(1e-6))
    z["relative"] = _log(anchor / q.comp)
    z["market"] = np.log(weighted_median(h.indexed_price.to_numpy()[j], w).clip(1e-6)) - z.rate
    site_inputs = _site_inputs(h, q, site, dist < 8)
    return pd.concat([z, site_inputs, quality.assign(anchor=anchor)], axis=1)


_AUXILIARY = ["fee_group", "fee_known", "fee_error", "anchor"]


def physical_features(
    sales: pd.DataFrame, features: pd.DataFrame, *, snapshot: ComparableSales
) -> pd.DataFrame:
    """Prepare a month of training inputs once, including the anchor and fee diagnostics."""
    dates = sales.loc[features.index, "sold_date"]
    if not ((dates >= snapshot.origin) & (dates < snapshot.origin + pd.DateOffset(months=1))).all():
        raise ValueError("Training examples must fall in the snapshot month")
    return _expand(_History.before(sales, snapshot), features, predict=False)


def _weights(features: pd.DataFrame, dates: pd.Series) -> np.ndarray:
    """Downweight imputed fees by the historical error of similarly supported estimates."""
    weight = pd.Series(1.0, index=features.index)
    errors = features.fee_error.clip(upper=40)
    for month, rows in features.groupby(dates.dt.to_period("M")):
        risk = np.full(6, 10.0)
        risk[0] = 20.0
        past = errors.loc[(dates < month.to_timestamp() - LAG) & errors.notna()]
        for group, values in past.groupby(features.fee_group):
            risk[int(group)] = (values.sum() + 2000) / (len(values) + 200)
        unknown = rows.loc[~rows.fee_known]
        estimate = risk[unknown.fee_group.to_numpy()]
        weight.loc[unknown.index] = np.maximum(0.2, 1.0 / (1.0 + (estimate / 10.0) ** 2))
    return (weight / weight.mean()).to_numpy()


def _inputs(features: pd.DataFrame) -> pd.DataFrame:
    x = features.drop(columns=_AUXILIARY)
    if (
        x.shape[1] != 68
        or not x.columns.is_unique
        or x.columns.str.startswith(("ask", "listing", "sold")).any()
    ):
        raise ValueError("Expected 68 independent physical inputs")
    return x


@dataclass(frozen=True)
class PhysicalPrice:
    """Raw independent price, before market, neighborhood or layout corrections."""

    estimator: LGBMRegressor
    history: _History

    @classmethod
    def fit(
        cls,
        sales: pd.DataFrame,
        features: pd.DataFrame,
        *,
        snapshot: ComparableSales,
        params: dict[str, Any] | None = None,
    ) -> PhysicalPrice:
        """Fit on concatenated monthly physical_features with strictly mature outcomes."""
        rows = sales.loc[features.index]
        if (
            rows.empty
            or not rows.index.is_unique
            or not (rows.sold_date < snapshot.origin - LAG).all()
        ):
            raise ValueError("Require unique training sales strictly before the snapshot cutoff")
        weights = _weights(features, rows.sold_date)
        target = (rows.sold_price / features.anchor).to_numpy().clip(0.55, 1.8)
        estimator = LGBMRegressor(**(physical_params() if params is None else params))
        estimator.fit(_inputs(features), target, sample_weight=weights)
        return cls(estimator, _History.before(sales, snapshot))

    def predict(self, frame: pd.DataFrame, features: pd.DataFrame) -> np.ndarray:
        """Use raw no-ask comparables, applying the query-time fee rule exactly once."""
        if not frame.index.equals(features.index):
            raise ValueError("Prediction rows and comparables must be aligned")
        if frame.empty:
            return np.empty(0)
        expanded = _expand(self.history, features, predict=True)
        ratio = np.asarray(self.estimator.predict(_inputs(expanded), validate_features=True))
        return expanded.anchor.to_numpy() * ratio
