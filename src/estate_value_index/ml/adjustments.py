"""Forward-only corrections to independent apartment prices, fitted once per origin."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd
from scipy.spatial import cKDTree

from estate_value_index.ml.features.comparables import LAG, meters, properties
from estate_value_index.ml.features.market import load_sales_index

# Expanding calibration windows. Layout needs six months of prior neighborhood forecasts.
_NEIGHBORHOOD_WARMUP = pd.DateOffset(months=18)
_LAYOUT_WARMUP = pd.DateOffset(months=24)
_LAYOUT_MIN_ROWS = 500


def _market_factor(index: pd.Series, origin: pd.Timestamp) -> float:
    """Forecast the gap from the last fully observed month, with seasonal ridge regression."""
    known = index.loc[index.index < (origin - LAG).replace(day=1)]
    if known.empty:
        return 1.0
    latest = pd.Timestamp(known.index[-1])
    steps = 12 * (origin.year - latest.year) + origin.month - latest.month
    horizon = pd.DateOffset(months=steps)
    months = pd.date_range("2022-04-01", latest - horizon, freq="MS")
    if months.empty:
        return 1.0
    # Compare like horizons. The last row is the forecast and never enters the fit.
    dates = months.insert(len(months), latest)
    phase = (dates.month.to_numpy() + steps) * 2 * np.pi / 12
    values = known.reindex(dates).to_numpy(float)
    quarterly = known.reindex(dates - pd.DateOffset(months=3)).to_numpy(float)
    monthly = known.reindex(dates - pd.DateOffset(months=1)).to_numpy(float)
    target = known.reindex(months + horizon).to_numpy(float)
    levels = np.concatenate((values, quarterly, monthly, target))
    if not (np.isfinite(levels) & (levels > 0)).all():
        return 1.0
    basis = np.column_stack(
        (
            np.sin(phase),
            np.cos(phase),
            np.sin(2 * phase),
            np.cos(2 * phase),
            np.log(values / quarterly),
            np.log(values / monthly),
        )
    )
    x = (basis - basis[:-1].mean(axis=0)) / basis[:-1].std(axis=0).clip(min=0.0001)
    y = np.log(target / values[:-1])
    train = x[:-1]
    beta = np.linalg.solve(train.T @ train + 24 * np.eye(6), train.T @ (y - y.mean()))
    return float(np.exp(np.clip(0.60 * (x[-1] @ beta), -0.03, 0.03)))


@dataclass(frozen=True)
class _Neighborhood:
    tree: cKDTree
    area: np.ndarray
    age: np.ndarray
    residual: np.ndarray

    @classmethod
    def before(cls, sales: pd.DataFrame, levels: pd.Series, cutoff: pd.Timestamp) -> _Neighborhood:
        dates = sales.sold_date
        recent = sales.loc[(dates < cutoff) & (dates >= cutoff - pd.Timedelta(days=365))]
        price = levels.loc[recent.index]
        area = recent.living_area.to_numpy(float)
        error = pd.Series(np.log(recent.sold_price / price), index=recent.index).clip(-0.25, 0.25)
        month = recent.sold_date.dt.to_period("M")
        # Remove shared market and price/size effects before borrowing nearby errors.
        cohort = error.groupby(
            [
                month,
                recent.municipality.eq("Stockholm").fillna(False),
                np.searchsorted([4e6, 8e6], price),
                np.searchsorted([45, 80], area),
            ]
        )
        center = (cohort.transform("sum") + 15 * error.groupby(month).transform("mean")) / (
            cohort.transform("size") + 15
        )
        age = (cutoff - recent.sold_date).dt.days.to_numpy(float)
        return cls(cKDTree(meters(recent)), area, age, (error - center).to_numpy(float))

    def correction(self, query: pd.DataFrame) -> np.ndarray:
        pairs = cKDTree(meters(query)).sparse_distance_matrix(self.tree, 300, output_type="ndarray")
        # Exclude the site itself, including possible repeat sales of the same unit.
        neighbors = pairs[pairs["v"] > 15]
        i, j, distance = neighbors["i"], neighbors["j"], neighbors["v"]
        gap = np.abs(np.log(query.living_area.to_numpy(float)[i] / self.area[j]))
        weight = np.exp(-gap / 0.45) * np.exp2(-self.age[j] / 90) * np.exp(-distance / 120)
        support = np.bincount(i, weights=weight, minlength=len(query))
        total = np.bincount(i, weights=weight * self.residual[j], minlength=len(query))
        return np.clip(total / (18 + support), -0.04, 0.04)


@dataclass(frozen=True)
class _Buildings:
    tree: cKDTree
    dates: np.ndarray
    area: np.ndarray
    rooms: np.ndarray
    floor: np.ndarray

    @classmethod
    def from_sales(cls, past: pd.DataFrame) -> _Buildings:
        return cls(
            cKDTree(meters(past)),
            past.sold_date.to_numpy().astype("int64"),
            past.living_area.to_numpy(float),
            past.rooms.to_numpy(float),
            past.floor.to_numpy(float),
        )

    def _nearest(self, query: pd.DataFrame) -> tuple[np.ndarray, np.ndarray]:
        """Resolve ties at the 32-row limit by recency then physical attributes."""
        points = meters(query)
        pairs = cKDTree(points).sparse_distance_matrix(self.tree, 8, output_type="ndarray")
        i, j = pairs["i"], pairs["j"]
        d2 = ((self.tree.data[j] - points[i]) ** 2).sum(axis=1)
        inside = d2 < 64
        i, j, d2 = i[inside], j[inside], d2[inside]
        order = np.lexsort(
            (
                self.floor[j],
                self.rooms[j],
                self.area[j],
                self.tree.data[j, 1],
                self.tree.data[j, 0],
                -self.dates[j],
                d2,
                i,
            )
        )
        i, j = i[order], j[order]
        counts = np.bincount(i, minlength=len(query))
        rank = np.arange(len(i)) - np.repeat(np.cumsum(counts) - counts, counts)
        indices = np.zeros((len(query), 32), dtype=int)
        use = rank < 32
        indices[i[use], rank[use]] = j[use]
        return indices, np.arange(32) < counts[:, None]

    def design(self, query: pd.DataFrame, level: np.ndarray) -> np.ndarray:
        indices, near = self._nearest(query)
        area = query.living_area.to_numpy(float)[:, None]
        rooms = query.rooms.to_numpy(float)[:, None]
        floor = query.floor.to_numpy(float)[:, None]
        other_area = self.area[indices]
        other_floor = self.floor[indices]
        similar = near & (np.abs(np.log(other_area / area)) < 0.18)
        observed = near & np.isfinite(other_floor) & np.isfinite(floor)

        def share(condition: np.ndarray, group: np.ndarray) -> np.ndarray:
            return (condition & group).sum(axis=1) / (3 + group.sum(axis=1))

        above_all = np.where(observed, other_floor, -np.inf).max(axis=1) < floor[:, 0]
        per_room = area / np.maximum(rooms, 0.5)
        physical = np.column_stack(
            (
                area < 40,
                area > 95,
                np.isfinite(rooms) & (rooms % 1 != 0),
                per_room < 19,
                per_room > 32,
                floor >= 3,
                floor <= 0,
                share(floor > other_floor, observed),
                share(floor < other_floor, observed),
                (observed.sum(axis=1) >= 3) & above_all,
                share(np.abs(other_floor - floor) < 0.1, similar & observed),
                share(rooms > self.rooms[indices], similar),
                share(rooms < self.rooms[indices], similar),
                np.log1p(near.sum(axis=1)),
                np.log1p((near & (np.abs(other_area - area) < 0.5)).sum(axis=1)),
            )
        )
        tier = np.log(level[:, None] / area / 90000).clip(-0.8, 0.8)
        return np.column_stack((physical, physical * tier))


@dataclass(frozen=True)
class _Layout:
    buildings: _Buildings
    mean: np.ndarray
    scale: np.ndarray
    beta: np.ndarray

    @classmethod
    def fit(cls, buildings: _Buildings, design: np.ndarray, target: np.ndarray) -> _Layout:
        mean = design.mean(axis=0)
        scale = design.std(axis=0, ddof=1).clip(min=0.08)
        x = ((design - mean) / scale).clip(-4, 4)
        beta = np.zeros(x.shape[1])
        penalty = 1000 * np.eye(x.shape[1])
        for _ in range(4):
            weight = 1 / np.sqrt(1 + ((target - x @ beta) / 0.06) ** 2)
            beta = np.linalg.solve((x.T * weight) @ x + penalty, x.T @ (target * weight))
        return cls(buildings, mean, scale, beta)

    def correction(self, query: pd.DataFrame, level: np.ndarray) -> np.ndarray:
        design = self.buildings.design(query, level)
        x = ((design - self.mean) / self.scale).clip(-4, 4)
        return (x @ self.beta).clip(-0.04, 0.04)


def _fit_layout(
    sales: pd.DataFrame, levels: pd.Series, history: pd.DataFrame, start: pd.Timestamp
) -> _Layout | None:
    """Replay the pre-layout price at each training origin before fitting residuals."""
    training = sales.loc[sales.sold_date >= start]
    if len(training) < _LAYOUT_MIN_ROWS:
        return None
    designs, errors = [], []
    for period, rows in training.groupby(training.sold_date.dt.to_period("M"), sort=True):
        cutoff = period.to_timestamp() - LAG
        past = history.loc[history.sold_date < cutoff]
        if past.empty:
            continue
        neighborhood = _Neighborhood.before(sales, levels, cutoff)
        homes = history.loc[rows.index]
        base = levels.loc[rows.index].to_numpy(float) * np.exp(neighborhood.correction(homes))
        designs.append(_Buildings.from_sales(past).design(homes, base))
        error = np.log(rows.sold_price.to_numpy(float) / base).clip(-0.35, 0.35)
        errors.append(error - np.median(error))
    if sum(map(len, errors)) < _LAYOUT_MIN_ROWS:
        return None
    return _Layout.fit(_Buildings.from_sales(history), np.vstack(designs), np.concatenate(errors))


@dataclass(frozen=True)
class PriceAdjustments:
    """Frozen market, neighborhood and layout corrections for one prediction month."""

    market: float
    neighborhood: _Neighborhood | None
    layout: _Layout | None

    @classmethod
    def fit(
        cls,
        sales: pd.DataFrame,
        independent: pd.Series,
        origin: pd.Timestamp,
    ) -> PriceAdjustments:
        """Use only eligible rows with a forward, unadjusted independent prediction in SEK."""
        if origin != origin.normalize().replace(day=1):
            raise ValueError("Prediction origin must be a month start")
        if not sales.index.is_unique or not sales.index.equals(independent.index):
            raise ValueError("Forward prices must align with the full sales index")
        cutoff = origin - LAG
        if not (sales.sold_date < cutoff).all():
            raise ValueError("Adjustment training sales must precede the cutoff")
        first = sales.sold_date.min().replace(day=1)
        train = sales.loc[(sales.sold_date >= first + _NEIGHBORHOOD_WARMUP) & independent.notna()]
        if train.empty:
            return cls(1.0, None, None)
        raw = independent.loc[train.index].astype(float)
        if not (np.isfinite(raw) & (raw > 0)).all():
            raise ValueError("Forward prices must be finite and positive")
        index = load_sales_index()
        market = (
            index.set_index("market_month").market_ppsqm_index.sort_index()
            if not index.empty
            else pd.Series(dtype=float, index=pd.DatetimeIndex([]))
        )
        months = train.sold_date.dt.to_period("M").dt.to_timestamp()
        factors = {month: _market_factor(market, month) for month in months.unique()}
        levels = raw * months.map(factors)
        physical = properties(sales).assign(sold_date=sales.sold_date)
        return cls(
            _market_factor(market, origin),
            _Neighborhood.before(train, levels, cutoff),
            _fit_layout(train, levels, physical, first + _LAYOUT_WARMUP),
        )

    def predict(self, frame: pd.DataFrame, independent: np.ndarray) -> np.ndarray:
        """Adjust SEK prices without any dependence on the subject's ask or eventual sale."""
        if independent.shape != (len(frame),):
            raise ValueError("Expected one independent price per home")
        if not (np.isfinite(independent) & (independent > 0)).all():
            raise ValueError("Independent prices must be finite and positive")
        result = independent.astype(float) * self.market
        if self.neighborhood is None or frame.empty:
            return result
        homes = properties(frame)
        valid = (homes.latitude.between(58, 61) & homes.longitude.between(16, 20)).to_numpy()
        if valid.any():
            result[valid] *= np.exp(self.neighborhood.correction(homes.loc[valid]))
        use = valid & homes.floor.notna().to_numpy()
        if self.layout is not None and use.any():
            result[use] *= np.exp(self.layout.correction(homes.loc[use], result[use]))
        return result
