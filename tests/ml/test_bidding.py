"""Chronology and serving invariants of the asking-price route."""

import numpy as np
import pandas as pd
import pytest

from estate_value_index.ml.bidding import BidPrice, _NearbyAsks, bid_params
from estate_value_index.ml.features.comparables import LAG, ComparableSales

ORIGIN = pd.Timestamp("2025-05-01")


def _batch() -> tuple[pd.DataFrame, pd.DataFrame, pd.Series, pd.Series]:
    dates = pd.date_range("2024-07-01", ORIGIN, freq="MS").repeat(25)
    row = np.arange(len(dates))
    ask = np.where(row % 2, 4_995_000.0, 5_000_000.0)
    sales = pd.DataFrame(
        {
            "sold_date": dates,
            "latitude": 59.33,
            "longitude": 18.06,
            "area": "Vasastan",
            "municipality": "Stockholm",
            "living_area": 50 + row % 3,
            "listing_price": ask,
            "sold_price": ask * np.where(row % 2, 1.1, 0.96),
        }
    )
    train = sales.loc[(sales.sold_date >= "2025-01-01") & (sales.sold_date < ORIGIN - LAG)]
    features = pd.concat(
        [
            ComparableSales.before(sales, group.sold_date.iloc[0], with_ask=True).transform(group)
            for _, group in train.groupby("sold_date")
        ]
    )
    independent = pd.Series(5_050_000.0, index=sales.index)
    bids = sales.listing_price.where(sales.sold_date >= "2025-01-01")
    return sales, features, independent, bids


def test_bid_forecasts_ignore_immature_sales_and_preserve_query_order() -> None:
    sales, train, independent, bids = _batch()
    model = BidPrice.fit(sales, train, independent, bids, origin=ORIGIN)
    assert model.estimator.n_features_in_ == 53
    assert model.calibration is not None
    query = sales.tail(4)
    features = ComparableSales.before(sales, ORIGIN, with_ask=True).transform(query)
    anchors = independent.loc[query.index].to_numpy()
    raw = model.predict(query, features, anchors, calibrated=False)
    result = model.predict(query, features, anchors)
    assert np.all(result > 0) and np.any(raw != result)
    assert np.max(abs(np.log(result / raw))) <= 0.04 + 1e-12
    future = sales.sold_date >= ORIGIN - LAG
    assert (sales.sold_date == ORIGIN - LAG).any()
    changed = sales.copy()
    changed.loc[future, ["sold_price", "listing_price"]] = 1.0
    replay = BidPrice.fit(changed, train, independent, bids.mask(future, 1), origin=ORIGIN)
    np.testing.assert_array_equal(
        replay.predict(query.iloc[::-1], features.iloc[::-1], anchors[::-1]), result[::-1]
    )
    with pytest.raises(ValueError, match="matching indices"):
        model.predict(query, features.iloc[::-1], anchors)


def test_cold_start_returns_uncalibrated_tree_and_rejects_misaligned_training() -> None:
    sales, train, independent, bids = _batch()
    params = bid_params() | {"n_estimators": 4}
    model = BidPrice.fit(sales, train, independent, bids * np.nan, origin=ORIGIN, params=params)
    assert model.estimator.n_estimators == 4
    assert model.calibration is None
    query = sales.tail(4)
    features = ComparableSales.before(sales, ORIGIN, with_ask=True).transform(query)
    anchors = independent.loc[query.index].to_numpy()
    np.testing.assert_array_equal(
        model.predict(query, features, anchors),
        model.predict(query, features, anchors, calibrated=False),
    )
    with pytest.raises(ValueError, match="positive listing_price"):
        model.predict(query, features.assign(ask=0), anchors)
    with pytest.raises(ValueError, match="snapshot cutoff"):
        BidPrice.fit(sales, train, independent, bids, origin=pd.Timestamp("2025-03-01"))
    with pytest.raises(ValueError, match="positive independent"):
        BidPrice.fit(sales, train, independent * np.nan, bids, origin=ORIGIN)
    with pytest.raises(ValueError, match="matching unique"):
        BidPrice.fit(sales, train, independent, bids.iloc[::-1], origin=ORIGIN)


def test_nearby_asks_use_only_prior_180_days_and_shrink_sparse_counts() -> None:
    history = pd.DataFrame(
        {
            "sold_date": ORIGIN - pd.to_timedelta([181, 180, 90, 1, 0], unit="D"),
            "latitude": 59.33,
            "longitude": 18.06,
            "living_area": [50, 50, 100, 50, 50],
            "ask": [4_995_000, 4_995_000, 4_995_000, 5_000_000, 4_995_000],
        }
    )
    query = history.tail(1)
    result = _NearbyAsks.before(history, ORIGIN).comparisons(query)
    np.testing.assert_allclose(result[0], [np.log(3), *([1 / 17, 2 / 17, 1 / 17, 1 / 17] * 2)])
    np.testing.assert_array_equal(
        _NearbyAsks.before(history.iloc[:0], ORIGIN).comparisons(query), np.zeros((1, 9))
    )
    mixed = pd.concat([query.assign(latitude=np.nan), query, query.assign(longitude=np.nan)])
    compared = _NearbyAsks.before(history, ORIGIN).comparisons(mixed)
    np.testing.assert_array_equal(compared[[0, 2]], np.zeros((2, 9)))
    np.testing.assert_array_equal(compared[1], result[0])
