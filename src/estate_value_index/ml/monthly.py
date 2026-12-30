"""Monthly forward training and a shared physical estimate for both serving paths."""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass, replace
from typing import Any

import numpy as np
import pandas as pd
from lightgbm import LGBMRegressor

from estate_value_index.ml.adjustments import PriceAdjustments
from estate_value_index.ml.bidding import BidPrice, bid_params
from estate_value_index.ml.features.comparables import LAG, ComparableSales, asking_prices, number
from estate_value_index.ml.physical import PhysicalPrice, physical_features, physical_params


def recent_window_start(rows: pd.DataFrame, months: int) -> pd.Timestamp:
    """First day of the trailing calendar window including the newest sale month."""
    if months < 1 or rows.empty or rows.sold_date.isna().any():
        raise ValueError("Expected dated sales and a positive month count")
    latest = pd.Timestamp(rows.sold_date.max()).normalize().replace(day=1)
    return latest - pd.DateOffset(months=months - 1)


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


def recipe(with_ask: bool, seed: int | None = None) -> dict[str, Any]:
    params = bid_params() if with_ask else physical_params()
    if seed is not None:
        params["random_state"] = seed
    return params


def _properties_only(frame: pd.DataFrame) -> pd.DataFrame:
    """Whitelist inputs before crossing into either valuation path."""
    return frame.reindex(
        columns=[
            "living_area",
            "rooms",
            "floor",
            "monthly_fee",
            "construction_year",
            "latitude",
            "longitude",
            "elevator",
            "balcony",
            "area",
            "municipality",
        ]
    )


def _batches(
    sales: pd.DataFrame, *, with_ask: bool
) -> Iterator[tuple[ComparableSales, pd.DataFrame]]:
    months = sales.sold_date.dt.to_period("M").dt.to_timestamp()
    start = months.min() + pd.DateOffset(months=6)
    if not (months >= start).any():
        raise ValueError("Need sales after six months of comparable history")
    for month, rows in sales.loc[months >= start].groupby(months, sort=True):
        snapshot = ComparableSales.before(sales, pd.Timestamp(month), with_ask=with_ask)
        yield snapshot, snapshot.transform(rows)


def monthly_features(sales: pd.DataFrame, *, with_ask: bool = True) -> pd.DataFrame:
    return pd.concat([frame for _, frame in _batches(sales, with_ask=with_ask)])


def route_features(matrix: pd.DataFrame, *, with_ask: bool) -> pd.DataFrame:
    if with_ask:
        return matrix.loc[matrix.ask.notna()]
    return matrix.loc[:, ~matrix.columns.str.startswith("ask")]


@dataclass(frozen=True)
class ForwardHistory:
    """One chronological pass. The two forecast columns are always out of time."""

    sales: pd.DataFrame
    physical: pd.DataFrame
    asks: pd.DataFrame
    independent: pd.Series
    bids: pd.Series

    @classmethod
    def build(cls, sales: pd.DataFrame, *, with_ask: bool) -> ForwardHistory:
        rows = _properties_only(sales).assign(
            sold_date=sales.sold_date, sold_price=sales.sold_price
        )
        offers = rows.assign(listing_price=asking_prices(sales)) if with_ask else rows
        independent = pd.Series(np.nan, index=rows.index)
        bids = independent.copy()
        physical: list[pd.DataFrame] = []
        asks: list[pd.DataFrame] = []
        bid_start = rows.sold_date.min().replace(day=1) + pd.DateOffset(months=18)
        for snapshot, matrix in _batches(offers, with_ask=with_ask):
            month = snapshot.origin
            past = rows.loc[rows.sold_date < month - LAG]
            blind = replace(snapshot, premiums=None)
            x = route_features(matrix, with_ask=False)
            query = rows.loc[x.index]
            batch = physical_features(pd.concat([past, query]), x, snapshot=blind)
            # Use the comparable estimate while the first few training months mature.
            train = _mature(physical, past.index)
            if len(train) < 3000:
                independent.loc[x.index] = batch.anchor
            else:
                model = PhysicalPrice.fit(past, train, snapshot=blind)
                independent.loc[x.index] = model.predict(_properties_only(query), x)
            physical.append(batch)
            if not with_ask:
                continue
            current = route_features(matrix, with_ask=True)
            if month >= bid_start and not current.empty:
                train = _mature(asks, past.index)
                if not train.empty:
                    bid = BidPrice.fit(
                        offers.loc[past.index],
                        train,
                        independent.loc[past.index],
                        bids.loc[past.index],
                        origin=month,
                        calibrated=False,
                    )
                    idx = current.index
                    bids.loc[idx] = bid.predict(
                        offers.loc[idx].drop(columns=["sold_price", "sold_date"]),
                        current,
                        independent.loc[idx].to_numpy(),
                        calibrated=False,
                    )
            asks.append(current)
        return cls(
            offers,
            pd.concat(physical),
            pd.concat(asks) if asks else pd.DataFrame(),
            independent,
            bids,
        )

    def window(self, origin: pd.Timestamp) -> TrainingWindow:
        rows = self.sales.loc[self.sales.sold_date < origin - LAG]
        return TrainingWindow(
            rows,
            origin,
            self.physical.loc[self.physical.index.isin(rows.index)],
            self.asks.loc[self.asks.index.isin(rows.index)],
            self.independent.loc[rows.index],
            self.bids.loc[rows.index],
        )


def _mature(batches: list[pd.DataFrame], index: pd.Index) -> pd.DataFrame:
    if not batches:
        return pd.DataFrame()
    table = pd.concat(batches)
    return table.loc[table.index.isin(index)]


@dataclass(frozen=True)
class TrainingWindow:
    sales: pd.DataFrame
    origin: pd.Timestamp
    physical: pd.DataFrame
    asks: pd.DataFrame
    independent: pd.Series
    bids: pd.Series

    def fit_physical(self, params: dict[str, Any]) -> PhysicalPrice:
        past = self.sales.drop(columns="listing_price", errors="ignore")
        snapshot = ComparableSales.before(past, self.origin, with_ask=False)
        return PhysicalPrice.fit(past, self.physical, snapshot=snapshot, params=params)

    def fit_route(
        self,
        model_id: str,
        feature_set: str,
        physical: PhysicalPrice,
        *,
        with_ask: bool,
        params: dict[str, Any],
    ) -> MonthlyValuation:
        if with_ask:
            route = BidPrice.fit(
                self.sales,
                self.asks,
                self.independent,
                self.bids,
                origin=self.origin,
                params=params,
            )
            snapshot = ComparableSales.before(self.sales, self.origin, with_ask=True)
        else:
            past = self.sales.drop(columns="listing_price", errors="ignore")
            route = PriceAdjustments.fit(past, self.independent, self.origin)
            snapshot = ComparableSales.before(past, self.origin, with_ask=False)
        return MonthlyValuation(model_id, feature_set, snapshot, physical, route)


@dataclass(frozen=True)
class MonthlyValuation:
    """Both artifacts carry the same physical estimate, so each can serve independently."""

    model_id: str
    feature_set: str
    snapshot: ComparableSales
    physical: PhysicalPrice
    route: BidPrice | PriceAdjustments

    @property
    def estimator(self) -> LGBMRegressor:
        return self.route.estimator if isinstance(self.route, BidPrice) else self.physical.estimator

    @property
    def model_type(self) -> str:
        return "lightgbm_shared_bid" if self.requires_listing_price else "lightgbm_shared_physical"

    @property
    def requires_listing_price(self) -> bool:
        return isinstance(self.route, BidPrice)

    @property
    def numeric_features(self) -> list[str]:
        return list(self.estimator.feature_name_)

    @property
    def categorical_features(self) -> list[str]:
        return []

    def predict(self, frame: pd.DataFrame) -> np.ndarray:
        if frame.empty:
            return np.empty(0)
        if len(frame) > 4096:
            return np.concatenate(
                [self.predict(frame.iloc[i : i + 4096]) for i in range(0, len(frame), 4096)]
            )
        query = _properties_only(frame.reset_index(drop=True))
        offered = query
        if isinstance(self.route, BidPrice):
            prices = asking_prices(frame).reset_index(drop=True)
            if prices.isna().any():
                raise ValueError("A positive listing_price is required")
            offered = query.assign(listing_price=prices)
        matrix = self.snapshot.transform(offered)
        independent = self.physical.predict(query, route_features(matrix, with_ask=False))
        if isinstance(self.route, BidPrice):
            return self.route.predict(offered, matrix, independent)
        return self.route.predict(query, independent)
