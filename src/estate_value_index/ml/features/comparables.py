"""Monthly point-in-time comparables shared by fitting and serving.

A snapshot is private model state. Only its aggregate metadata may be exported to JSON.
"""

from __future__ import annotations

from dataclasses import dataclass

import h3
import numpy as np
import pandas as pd
from scipy.spatial import cKDTree

from estate_value_index.areas import normalize_area_for_model
from estate_value_index.ml.features.market import load_sales_index

DIFFERENCES = ("fee_m2", "floor", "rooms", "construction_year")
LAG = pd.Timedelta(days=30)


def number(frame: pd.DataFrame, column: str) -> pd.Series:
    if column not in frame:
        return pd.Series(np.nan, index=frame.index)
    return (
        pd.to_numeric(frame[column], errors="coerce")
        .astype(float)
        .replace([np.inf, -np.inf], np.nan)
    )


def asking_prices(frame: pd.DataFrame) -> pd.Series:
    price = number(frame, "listing_price")
    return price.where(price > 0)


def properties(frame: pd.DataFrame) -> pd.DataFrame:
    f = pd.DataFrame(index=frame.index)
    for col in (
        "living_area",
        "rooms",
        "floor",
        "monthly_fee",
        "construction_year",
        "latitude",
        "longitude",
    ):
        f[col] = number(frame, col)
    if not (f.living_area > 0).all():
        raise ValueError("A positive living_area is required")
    flags = {
        "true": 1.0,
        "false": 0.0,
        "1": 1.0,
        "0": 0.0,
        "ja": 1.0,
        "nej": 0.0,
        "1.0": 1.0,
        "0.0": 0.0,
    }
    for col in ("elevator", "balcony"):
        f[col] = (
            frame[col].astype(str).str.lower().map(flags).astype(float) if col in frame else np.nan
        )
    f["monthly_fee"] = f.monthly_fee.where(f.monthly_fee > 0)
    f["fee_m2"] = f.monthly_fee / f.living_area
    f["sqm_room"] = f.living_area / f.rooms.where(f.rooms > 0)
    return f


def _cells(f: pd.DataFrame) -> pd.Series:
    return pd.Series(
        [
            h3.latlng_to_cell(lat, lon, 10) if np.isfinite(lat + lon) else None
            for lat, lon in zip(f.latitude, f.longitude, strict=True)
        ],
        index=f.index,
    )


def meters(rows: pd.DataFrame) -> np.ndarray:
    """North/east metric coordinates for radius searches without a size dimension."""
    return np.column_stack(((rows.latitude - 59.33) * 111_200, (rows.longitude - 18) * 56_700))


def coordinates(f: pd.DataFrame) -> np.ndarray:
    # Stockholm tangent plane, in metres. Penalize log-size mismatch in the candidate search.
    return np.column_stack(
        ((f.longitude - 18.06) * 56800, (f.latitude - 59.33) * 111200, 320 * np.log(f.living_area))
    )


def weighted_median(values: np.ndarray, weights: np.ndarray) -> np.ndarray:
    order = np.argsort(values, axis=1)
    cumulative = np.take_along_axis(weights, order, 1).cumsum(1)
    position = (cumulative >= cumulative[:, -1:] * 0.5).argmax(1)
    rows = np.arange(len(values))
    return values[rows, order[rows, position]]


def weighted_mean(values: np.ndarray, weights: np.ndarray) -> np.ndarray:
    return np.sum(values * weights, axis=1) / np.maximum(weights.sum(1), 1e-15)


def neighbor_weights(
    distance: np.ndarray, delta: np.ndarray, age: np.ndarray, near: np.ndarray
) -> np.ndarray:
    w = np.exp(-distance / 180 - delta / 0.22 - age / 390) * (1 + 3 * near)
    return w / np.maximum(w.max(1)[:, None], 1e-60)


def _group(q: pd.DataFrame, history: pd.DataFrame, key: str, prefix: str) -> None:
    grouped = history.groupby(key, sort=False)["pp"].agg(["median", "size"])
    q[prefix + "_n"] = q[key].map(grouped["size"]).fillna(0)
    q[prefix + "_m2"] = q[key].map(grouped["median"])


@dataclass(frozen=True)
class ComparableSales:
    origin: pd.Timestamp
    market_month: pd.Timestamp
    market: dict[str, float]
    history: pd.DataFrame
    tree: cKDTree
    premiums: np.ndarray | None

    @classmethod
    def before(
        cls, sales: pd.DataFrame, origin: pd.Timestamp, *, with_ask: bool
    ) -> ComparableSales:
        if origin != origin.normalize().replace(day=1):
            raise ValueError("Prediction origin must be a month start")
        cutoff = origin - LAG
        past = sales.loc[sales.sold_date < cutoff]
        if past.empty:
            raise ValueError("No previous sales before the 30-day cutoff")
        index = load_sales_index()
        complete = (
            index.loc[index.market_month < cutoff.replace(day=1)].dropna()
            if not index.empty
            else index
        )
        if complete.empty:
            raise ValueError("No complete market history before the 30-day cutoff")
        latest = complete.iloc[-1]
        market = {
            k: float(latest[k])
            for k in ("market_ppsqm_index", "market_ppsqm_index_change_3m", "market_sales_volume")
        }
        if market["market_ppsqm_index"] <= 0:
            raise ValueError("Market index must be positive")
        f = properties(past)
        history = f[["living_area", "latitude", "longitude", *DIFFERENCES]].copy()
        history["age"] = (cutoff - past.sold_date).dt.days
        history["pp"] = past.sold_price / f.living_area
        history["area"] = past.area.map(normalize_area_for_model)
        history["h3_res10"] = _cells(f)
        premiums = (past.sold_price / asking_prices(past)).to_numpy(float) if with_ask else None
        return cls(
            origin,
            latest.market_month,
            market,
            history.reset_index(drop=True),
            cKDTree(coordinates(f)),
            premiums,
        )

    def metadata(self) -> dict[str, str | int]:
        return {
            "origin": self.origin.date().isoformat(),
            "sold_before": (self.origin - LAG).date().isoformat(),
            "market_month": self.market_month.date().isoformat(),
            "history_rows": len(self.history),
        }

    def transform(self, frame: pd.DataFrame) -> pd.DataFrame:
        q = properties(frame)
        q["building_age"] = self.origin.year - q.construction_year
        q["floor_lift"] = q.floor * (1 - q.elevator)
        q["season_sin"] = np.sin(self.origin.month * np.pi / 6)
        q["season_cos"] = np.cos(self.origin.month * np.pi / 6)
        q["area"] = frame.area.map(normalize_area_for_model) if "area" in frame else "unknown"
        q["municipality"] = frame.get("municipality", "unknown")
        q["h3_res10"] = _cells(q)
        q["h3_res9"] = q.h3_res10.map(lambda cell: h3.cell_to_parent(cell, 9) if cell else None)
        for key, value in self.market.items():
            q[key] = value
        q["market_months_since_2020"] = (self.origin.year - 2020) * 12 + self.origin.month
        self._neighbors(q)
        _group(q, self.history, "area", "area")
        _group(q, self.history, "h3_res10", "h3")
        for days in (90, 365):
            recent = self.history.loc[self.history.age <= days]
            grouped = recent.groupby("area", sort=False)["pp"].agg(["median", "size"])
            q[f"area_{days}"] = q.area.map(grouped["median"])
            q[f"area_n_{days}"] = q.area.map(grouped["size"]).fillna(0)
        q["micro_area_ppsqm_median"] = q.h3_m2.fillna(q.area_m2).fillna(q.local_m2)
        q["micro_area_ppsqm_count"] = q.h3_n
        if self.premiums is not None:
            q["ask"] = asking_prices(frame)
            q["ask_m2"] = q.ask / q.living_area
            q["ask_ratio"] = q.ask / q.comp
            q["ask_premium"] = q.pop("_premium")
            q["ask_adjusted"] = q.ask * q.ask_premium
            q["ask_round"] = q.ask % 100000
        return q

    def _neighbors(self, q: pd.DataFrame) -> None:
        h = self.history
        missing = q.latitude.isna() | q.longitude.isna()
        # A centroid is only a search origin. Never invent a precise cell or building match.
        search = q
        if missing.any():
            search = q.copy()
            for col in ("latitude", "longitude"):
                locations = q.area.map(h.groupby("area")[col].median()).fillna(h[col].median())
                search.loc[missing, col] = locations[missing]
        points = coordinates(search)
        _, j = self.tree.query(points, k=min(128, len(h)), workers=1)
        j = j.reshape(len(q), -1)
        offsets = self.tree.data[j, :2] - points[:, None, :2]
        distance = np.hypot(offsets[:, :, 0], offsets[:, :, 1])
        size = q.living_area.to_numpy()[:, None]
        neighbor_size = h.living_area.to_numpy()[j]
        delta = np.abs(np.log(neighbor_size / size))
        age = h.age.to_numpy()[j]
        pp = h.pp.to_numpy()[j]
        near = (distance < 8) & ~missing.to_numpy()[:, None]
        w = neighbor_weights(distance, delta, age, near)
        anchor = weighted_median(pp, w)
        q["comp"] = anchor * q.living_area
        q["local_m2"] = anchor
        q["local_mean"] = weighted_mean(pp, w)
        q["local_mad"] = weighted_median(abs(pp - anchor[:, None]), w) / anchor
        q["effective_n"] = w.sum(1) ** 2 / np.maximum((w * w).sum(1), 1e-30)
        q["nearest_m"] = np.where(missing, np.nan, distance.min(1))
        q["comp_age"] = weighted_mean(age, w)
        q["comp_size_ratio"] = weighted_mean(neighbor_size, w) / q.living_area
        for col in DIFFERENCES:
            values = h[col].to_numpy()[j]
            valid = w * np.isfinite(values)
            q["diff_" + col] = q[col] - np.where(
                valid.sum(1) > 0, weighted_mean(np.nan_to_num(values), valid), np.nan
            )
        q["h3_neighbor_ppsqm"] = weighted_median(pp, np.exp(-distance / 240 - age / 520))
        q["same_size_ppsqm_median"] = weighted_median(
            pp, np.exp(-distance / 280 - delta / 0.12 - age / 730)
        )
        q["same_size_ppsqm_count"] = (delta < 0.12).sum(1)
        q["recent_local"] = weighted_median(pp, np.exp(-distance / 400 - delta / 0.26 - age / 110))
        if self.premiums is not None:
            ratios = self.premiums[j]
            weights = w * np.isfinite(ratios)
            premium = weighted_median(np.clip(np.nan_to_num(ratios, nan=0.5), 0.5, 2), weights)
            observed = self.premiums[np.isfinite(self.premiums)]
            premium[weights.sum(1) < 0.05] = np.median(observed) if observed.size else np.nan
            q["_premium"] = premium
