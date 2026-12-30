"""Score identical monthly queries using the production recipe. Local trusted files only."""

import os
import sys
from pathlib import Path

import numpy as np
import pandas as pd

from estate_value_index.ml import monthly as v
from estate_value_index.ml.production_models import production_specs

OUT = Path("docs/internal")
INPUTS = [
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


def predict(history: v.ForwardHistory, query: pd.DataFrame, origin: pd.Timestamp) -> pd.DataFrame:
    window = history.window(origin)
    assert window.sales.sold_date.max() < origin - v.LAG
    physical = window.fit_physical(v.recipe(False))
    result = query[
        [
            "sold_date",
            "sold_price",
            "living_area",
            "rooms",
            "area",
            "municipality",
            "listing_price",
            "latitude",
        ]
    ].copy()
    for spec in production_specs():
        ask = spec.requires_listing_price
        model = window.fit_route(
            spec.model_id, spec.feature_set, physical, with_ask=ask, params=v.recipe(ask)
        )
        result["market"] = model.snapshot.market_month
        if ask:
            x = query.loc[query.listing_price.gt(0), [*INPUTS, "listing_price"]]
            result.loc[x.index, "ask"] = model.predict(x)
        else:
            result["blind"] = model.predict(query[INPUTS])
    result["routed"] = result.ask.fillna(result.blind)
    result["n_train"] = len(window.sales)
    assert np.isfinite(result.routed).all()
    return result


def score(name: str, history: v.ForwardHistory) -> None:
    fresh = pd.read_pickle(OUT / "fresh.pkl")
    queries = fresh.loc[fresh["add"]].copy()
    if name == "original":
        old = history.sales
        hist = old.loc[(old.sold_date >= "2025-07-01") & (old.sold_date < "2026-07-01")]
        queries = pd.concat([queries, hist.set_axis(-hist.index - 1)])
    forecasts = []
    for month, batch in queries.groupby(queries.sold_date.dt.to_period("M"), sort=True):
        result = predict(history, batch, month.to_timestamp())
        forecasts.append(result)
        print(name, month, len(batch), result.n_train.iloc[0], result.market.iloc[0], flush=True)
    predictions = pd.concat(forecasts)
    predictions.to_pickle(OUT / (name + ".scores"))
    recent = predictions.loc[predictions.index >= 0]
    for label, sample in [
        ("H2", recent),
        ("recorded ask", recent.loc[recent.ask.notna()]),
        ("missing ask", recent.loc[recent.ask.isna()]),
    ]:
        if sample.empty:
            continue
        error = (sample.routed - sample.sold_price).abs()
        fraction = error / sample.sold_price
        print(
            f"{name} {label} n={len(sample)} MAE={error.mean():,.0f} SEK "
            f"MdAPE={fraction.median():.2%} within10={fraction.le(0.1).mean():.2%}"
        )


if __name__ == "__main__":
    os.umask(0o077)
    for variant in sys.argv[1:] or ["original", "expanded"]:
        sales = pd.read_pickle(OUT / (variant + ".pkl"))
        score(variant, v.ForwardHistory.build(sales, with_ask=True))
