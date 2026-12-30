"""Contracts for the independent price before any calibration or bidding adjustment."""

import numpy as np
import pandas as pd
import pytest

from estate_value_index.ml.features.comparables import LAG, ComparableSales
from estate_value_index.ml.physical import (
    PhysicalPrice,
    _expand,
    _weights,
    physical_features,
    physical_params,
)


@pytest.fixture
def sales() -> pd.DataFrame:
    # Only the January home is mature at the start of April. Use nonconsecutive sale keys.
    return pd.DataFrame(
        {
            "sold_date": pd.to_datetime(["2024-01-01", "2024-04-04", "2024-04-07", "2024-07-14"]),
            "sold_price": [3_400_000, 3_800_000, 4_300_000, 4_900_000],
            "area": "Vasastan",
            "municipality": "Stockholm",
            "latitude": 59.34,
            "longitude": 18.04,
            "living_area": [50.0, 50.0, 60.0, 50.0],
            "monthly_fee": [2000.0, 3000.0, np.nan, 5000.0],
            "floor": [2, 1, 3, 2],
            "construction_year": [1930.0, 1960.0, np.nan, 1940.0],
            "listing_price": [1.0, 2.0, 3.0, 4.0],
        },
        index=[5, 14, 20, 99],
    )


def _training(sales: pd.DataFrame) -> pd.DataFrame:
    snapshot = ComparableSales.before(sales, pd.Timestamp("2024-04-01"), with_ask=False)
    x = snapshot.transform(sales.loc[[14, 20]])
    return physical_features(sales, x, snapshot=snapshot)


def test_physical_uses_only_mature_sales_and_explicit_features(sales: pd.DataFrame) -> None:
    train = _training(sales)
    changed = sales.assign(listing_price=10**8)
    changed.loc[[14, 20, 99], "sold_price"] = 1.0
    changed.loc[99, "monthly_fee"] = 1.0
    pd.testing.assert_frame_equal(train, _training(changed))
    assert train.fee_m2.tolist() == [60.0, 40.0]
    assert train.construction_year.tolist() == [1960.0, 1930.0]
    assert train.fee_known.tolist() == [True, False]
    assert train.fee_group.tolist() == [4, 4]
    assert train.floor_high.tolist() == [2, 2]
    snapshot = ComparableSales.before(sales, pd.Timestamp("2024-07-01"), with_ask=False)
    model = PhysicalPrice.fit(sales, train, snapshot=snapshot)
    assert model.estimator.n_features_in_ == 68
    assert "anchor" not in model.estimator.feature_name_
    assert not any(
        name.startswith(("ask", "listing", "sold")) for name in model.estimator.feature_name_
    )
    test = sales.loc[[99]]
    x = snapshot.transform(test)
    raw = model.predict(test, x)
    assert raw.shape == (1,) and raw[0] > 0
    np.testing.assert_array_equal(raw, model.predict(changed.loc[[99]], x))
    assert _expand(model.history, x, predict=True).fee_m2.iat[0] == 80.0
    assert x.fee_m2.iat[0] == 100.0
    assert model.predict(test.iloc[:0], x.iloc[:0]).size == 0


def test_centroid_never_provides_site_or_fee_evidence(sales: pd.DataFrame) -> None:
    snapshot = ComparableSales.before(sales, pd.Timestamp("2024-07-01"), with_ask=False)
    model = PhysicalPrice.fit(
        sales, _training(sales), snapshot=snapshot, params=physical_params() | {"n_estimators": 2}
    )
    frame = pd.DataFrame({"living_area": [50.0, 60.0]}, index=[7, 3])
    x = snapshot.transform(frame)
    inputs = _expand(model.history, x, predict=True)
    assert (inputs.site_n == 0).all() and (inputs.build == 0).all()
    assert inputs[["fee_m2", "floor_high", "construction_year"]].isna().all().all()
    price = model.predict(frame, x)
    assert np.isfinite(price).all() and (price > 0).all()
    with pytest.raises(ValueError, match="aligned"):
        model.predict(frame, x.iloc[::-1])


def test_fee_risk_uses_only_errors_strictly_before_lag() -> None:
    cutoff = pd.Timestamp("2024-07-01") - LAG
    dates = pd.Series(
        [
            cutoff - pd.Timedelta(days=1),
            cutoff,
            pd.Timestamp("2024-07-06"),
            pd.Timestamp("2024-07-10"),
        ]
    )
    data = pd.DataFrame(
        {
            "fee_group": [2, 2, 2, 0],
            "fee_error": [0.0, 40.0, np.nan, np.nan],
            "fee_known": [True, True, False, False],
        }
    )
    w = _weights(data, dates)
    assert w.mean() == pytest.approx(1.0)
    assert w[3] / w[0] == pytest.approx(0.2)
    assert w[2] / w[0] == pytest.approx(1 / (1 + (200 / 201) ** 2))
    data.loc[1, "fee_error"] = 0.0
    np.testing.assert_array_equal(w, _weights(data, dates))


def test_wrong_origin_or_leaky_inputs_fail_before_fit(sales: pd.DataFrame) -> None:
    train = _training(sales)
    early = ComparableSales.before(sales, pd.Timestamp("2024-04-01"), with_ask=False)
    late = ComparableSales.before(sales, pd.Timestamp("2024-07-01"), with_ask=False)
    with pytest.raises(ValueError, match="snapshot month"):
        physical_features(sales, train, snapshot=late)
    with pytest.raises(ValueError, match="strictly before"):
        PhysicalPrice.fit(sales, train, snapshot=early)
    with pytest.raises(ValueError, match="68 independent"):
        PhysicalPrice.fit(sales, train.assign(ask=1.0), snapshot=late)
