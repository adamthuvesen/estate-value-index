"""Chronology and physical placement invariants for the independent route."""

import numpy as np
import pandas as pd
import pytest

from estate_value_index.ml.adjustments import PriceAdjustments, _market_factor, _Neighborhood
from estate_value_index.ml.features.comparables import LAG


def test_market_uses_only_complete_pre_cutoff_months() -> None:
    origin = pd.Timestamp("2025-04-01")
    months = pd.date_range("2022-01-01", origin, freq="MS")
    index = pd.Series(100 + 5 * np.sin(np.arange(len(months)) * np.pi / 6), index=months)
    known = months < (origin - LAG).replace(day=1)
    factor = _market_factor(index, origin)
    assert 0 < abs(np.log(factor)) <= 0.030001
    assert _market_factor(index.where(known, 100000), origin) == factor
    assert _market_factor(index.iloc[:2], origin) == 1


def test_neighborhood_excludes_site_and_uses_only_mature_year() -> None:
    cutoff = pd.Timestamp("2025-04-01")
    sales = pd.DataFrame(
        {
            "sold_date": cutoff - pd.to_timedelta([10, 10, 0, 366, 365], unit="D"),
            "latitude": 59.33,
            "longitude": [18, 18.02, 18, 18, 18.02],
            "living_area": 65,
            "municipality": "Stockholm",
            "sold_price": [110, 90, 150, 150, 100],
        }
    )
    local = _Neighborhood.before(sales, pd.Series(100, index=sales.index), cutoff)
    assert sorted(local.age) == [10, 10, 365]
    homes = sales.iloc[:3].assign(longitude=[18, 18.001, 18.01])
    site, nearby, distant = local.correction(homes)
    assert site == distant == 0
    assert 0 < nearby <= 0.04


def test_sparse_history_and_invalid_training_inputs() -> None:
    origin = pd.Timestamp("2026-03-01")
    sales = pd.DataFrame({"sold_date": [origin - LAG - pd.Timedelta(days=1)]})
    independent = pd.Series([np.nan])
    model = PriceAdjustments.fit(sales, independent, origin)
    raw = np.array([3_000_000])
    np.testing.assert_array_equal(model.predict(sales, raw), raw)
    with pytest.raises(ValueError, match="cutoff"):
        PriceAdjustments.fit(sales.assign(sold_date=origin - LAG), independent, origin)
    with pytest.raises(ValueError, match="align"):
        PriceAdjustments.fit(sales, pd.Series(dtype=float), origin)
    with pytest.raises(ValueError, match="positive"):
        model.predict(sales, np.array([0]))


def test_layout_replay_is_order_independent_and_requires_observed_floor() -> None:
    # All rows share a site. Each month supplies more than 32 equidistant neighbors.
    origin = pd.Timestamp("2026-02-01")
    dates = pd.date_range("2023-01-01", periods=36, freq="MS").repeat(50)
    floor = np.tile([0, 1, 2, 3, 5], len(dates) // 5)
    sales = pd.DataFrame(
        {
            "sold_date": dates,
            "sold_price": 5_000_000 * np.exp(0.02 * (floor - 2)),
            "living_area": 65,
            "latitude": 59.33,
            "longitude": 18.0,
            "rooms": 2,
            "floor": floor,
            "municipality": "Stockholm",
        }
    )
    past = pd.Series(5_000_000.0, index=sales.index).where(dates >= pd.Timestamp("2024-07-01"))
    model = PriceAdjustments.fit(sales, past, origin)
    homes = sales.iloc[:4].assign(floor=[0, 5, np.nan, 2], latitude=[59.33, 59.33, 59.33, np.nan])
    raw = np.full(4, 5_000_000.0)
    result = model.predict(homes, raw)
    assert result[0] < result[1]
    assert result[2] == result[3] == raw[2] * model.market
    reversed_model = PriceAdjustments.fit(sales.iloc[::-1], past.iloc[::-1], origin)
    changed = homes.iloc[::-1].assign(sold_price=1, listing_price=100)
    np.testing.assert_allclose(
        reversed_model.predict(changed, raw)[::-1], result, rtol=0, atol=1e-5
    )
