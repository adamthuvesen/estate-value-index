"""Score identical monthly queries using the production recipe. Local trusted files only."""

import json
import os
from pathlib import Path

import numpy as np
import pandas as pd

from estate_value_index.ml import monthly as v
from estate_value_index.ml.production_models import production_specs
from scripts.local_sales import current_file, digest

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


def metrics(sample: pd.DataFrame, column: str = "routed") -> dict[str, float]:
    error = (sample[column] - sample.sold_price).abs()
    fraction = error / sample.sold_price
    return {
        "n": len(sample),
        "mae_sek": round(float(error.mean())),
        "mdape_pct": round(float(fraction.median() * 100), 3),
        "within_10_pct": round(float(fraction.le(0.1).mean() * 100), 2),
    }


def recent_sales(raw: pd.DataFrame, months: int = 6) -> pd.DataFrame:
    start = v.recent_window_start(raw, months)
    return raw.loc[raw.sold_date.ge(start)]


def evaluate(raw: pd.DataFrame) -> dict[str, dict[str, float]]:
    raw["sold_date"] = pd.to_datetime(raw.sold_date).dt.normalize()
    queries = recent_sales(raw)
    last = queries.sold_date.max().replace(day=1)
    sales = v.eligible_sales(raw, last)
    history = v.ForwardHistory.build(sales, with_ask=True)
    forecasts = []
    summary = {}
    for month, batch in queries.groupby(queries.sold_date.dt.to_period("M"), sort=True):
        result = predict(history, batch, month.to_timestamp())
        forecasts.append(result)
        summary[str(month)] = {**metrics(result), "history_rows": int(result.n_train.iloc[0])}
        print(month, len(batch), result.n_train.iloc[0], flush=True)
    recent = pd.concat(forecasts)
    if not recent.index.sort_values().equals(queries.index.sort_values()):
        raise ValueError("Holdout membership mismatch")
    summary["overall"] = metrics(recent)
    summary["all_asks_hidden"] = metrics(recent, "blind")
    for label, sample in [
        ("recorded_ask", recent.loc[recent.ask.notna()]),
        ("missing_ask", recent.loc[recent.ask.isna()]),
        ("missing_coordinates", recent.loc[recent.latitude.isna()]),
        (
            "inner",
            recent.loc[
                recent.municipality.eq("Stockholm")
                & recent.area.str.contains(
                    "Kungsholmen|Södermalm|Vasastan|Östermalm|Norrmalm|Gärdet", case=False
                )
            ],
        ),
    ]:
        if not sample.empty:
            summary[label] = metrics(sample)
    return summary


if __name__ == "__main__":
    os.umask(0o077)
    path = current_file()
    results = evaluate(pd.DataFrame(json.loads(path.read_bytes())))
    OUT.mkdir(parents=True, exist_ok=True)
    report = json.dumps({"sha256": digest(path), "metrics": results}, indent=2)
    (OUT / "evaluation.json").write_text(report + "\n")
    print(report)
