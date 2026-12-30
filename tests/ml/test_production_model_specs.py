from __future__ import annotations

import joblib
import numpy as np
import pandas as pd
import pytest

from estate_value_index.ml import production_models
from estate_value_index.ml.features.comparables import LAG, ComparableSales
from estate_value_index.ml.monthly import eligible_sales, monthly_features, route_features
from estate_value_index.ml.production_models import (
    LISTING_MODEL_ID,
    NO_LIST_MODEL_ID,
    ProductionModelSpec,
    _validate_production_spec,
    production_specs,
)


def test_default_production_specs_match_asking_price_contracts() -> None:
    no_list, listing = production_specs()

    assert no_list.requires_listing_price is False
    assert listing.requires_listing_price is True


def test_no_list_model_rejects_asking_price_features() -> None:
    spec = ProductionModelSpec(
        model_id=NO_LIST_MODEL_ID,
        feature_set="with_list_price_v1",
        requires_listing_price=False,
    )

    with pytest.raises(ValueError, match="asking-price signals"):
        _validate_production_spec(spec)


def test_listing_model_requires_listing_price_feature() -> None:
    spec = ProductionModelSpec(
        model_id=LISTING_MODEL_ID,
        feature_set="no_list_price_v1",
        requires_listing_price=True,
    )

    with pytest.raises(ValueError, match="must include listing_price"):
        _validate_production_spec(spec)


ORIGIN = pd.Timestamp("2026-01-01")


@pytest.fixture
def sales() -> pd.DataFrame:
    n = 460
    i = np.arange(n)
    return pd.DataFrame(
        {
            "sold_date": pd.date_range("2024-01-01", periods=n),
            "listing_id": i.astype(str),
            "area": "Solna",
            "municipality": "Solna",
            "address": "Test 1",
            "living_area": 45 + i % 40,
            "latitude": 59.35 + (i % 11) * 0.001,
            "longitude": 18.01,
            "sold_price": 2_000_000 + 50000 * (i % 40),
            "listing_price": np.where(i % 4 == 0, np.nan, 2_100_000 + 48000 * (i % 40)),
        }
    )


def test_eligibility_and_exact_event_duplicates(sales: pd.DataFrame) -> None:
    other = sales.iloc[:1].assign(address=" Test   1 ", listing_id="new")
    dirty = pd.concat(
        [
            sales,
            other,
            other.assign(sold_date=ORIGIN - LAG),
            other.assign(latitude=np.nan),
            other.assign(sold_date=ORIGIN, listing_id="future"),
        ]
    )
    result = eligible_sales(dirty, ORIGIN)
    assert len(result) == len(sales)
    assert result.sold_price.min() < 3_000_000
    with pytest.raises(ValueError, match="month start"):
        eligible_sales(sales, ORIGIN + pd.Timedelta(days=1))


def test_snapshot_strict_cutoff_and_point_in_time_parity(sales: pd.DataFrame) -> None:
    month = pd.Timestamp("2025-01-01")
    cutoff = month - LAG
    frozen = ComparableSales.before(sales, month, with_ask=True)
    assert frozen.history.age.min() == 1
    assert frozen.market_month + pd.offsets.MonthEnd() < cutoff
    altered = sales.copy()
    altered.loc[altered.sold_date >= cutoff, ["sold_price", "listing_price"]] = 99
    query = sales.loc[sales.sold_date == month]
    baseline = frozen.transform(query)
    replay = ComparableSales.before(altered, month, with_ask=True)
    pd.testing.assert_frame_equal(replay.transform(query), baseline)
    batch = monthly_features(sales)
    pd.testing.assert_frame_equal(batch.loc[query.index], baseline, check_dtype=False)
    assert len(baseline.columns) == 55
    assert not set(baseline) & {
        "sold_date",
        "sold_price",
        "address",
        "days_on_market",
        "listing_id",
        "price_per_sqm",
    }
    assert len(route_features(batch, with_ask=False).columns) == 49


def test_missing_coordinates_no_ask_history_or_unseen_cell(sales: pd.DataFrame) -> None:
    single = sales.iloc[:1]
    snapshot = ComparableSales.before(single, ORIGIN, with_ask=False)
    assert snapshot.premiums is None
    assert not {"address", "listing_id", "listing_price", "sold_price"} & set(snapshot.history)
    raw = pd.DataFrame([{"living_area": 47, "area": "Unknown", "listing_price": 900000}])
    f = snapshot.transform(raw)
    assert f.h3_res10.isna().all() and f.nearest_m.isna().all()
    assert f.h3_n.item() == 0 and np.isfinite(f.comp.item())
    assert not any(f.columns.str.startswith("ask"))
    pd.testing.assert_frame_equal(f, snapshot.transform(raw.drop(columns="listing_price")))


def test_tuning_runs_once_per_route_and_artifacts_serve(
    tmp_path, monkeypatch, sales: pd.DataFrame
) -> None:
    calls = []

    def tune(history, window, spec, params):
        calls.append(spec.model_id)
        assert window.sales.sold_date.max() < pd.Timestamp("2025-02-01")
        return dict(params, n_estimators=8)

    monkeypatch.setattr(production_models, "_tune", tune)
    monkeypatch.setattr(production_models, "is_gcs_enabled", lambda: False)
    results = production_models.train_and_persist_production_models(
        raw_frame=sales, model_dir=tmp_path, as_of="2026-01-01", tune=True
    )
    assert calls == [NO_LIST_MODEL_ID, LISTING_MODEL_ID]
    for result in results.values():
        assert result.model.estimator.n_estimators == 8
        assert result.metrics["training_parameters"]["lightgbm"]["n_estimators"] == 8
        assert result.metrics["data_fingerprint"]["rows"] == len(sales)
        assert result.metrics["production_n_train"] < len(sales)
        assert result.metrics["evaluation_snapshot"]["sold_before"] < result.metrics["test_start"]
    query = sales.iloc[-2:].assign(area="Unseen", listing_price=3_000_000)
    fallback = joblib.load(results[NO_LIST_MODEL_ID].artifact_paths["model"])
    p = fallback.predict(query)
    np.testing.assert_array_equal(
        p, fallback.predict(query.assign(listing_price=10, sold_price=7, address="Different"))
    )
    np.testing.assert_array_equal(p, fallback.predict(query.drop(columns=["listing_price"])))
    ask = results[LISTING_MODEL_ID].model
    assert np.isfinite(ask.predict(query)).all()
    assert ask.model_type == "lightgbm_shared_bid"
    assert fallback.model_type == "lightgbm_shared_physical"
    assert fallback.snapshot.premiums is None
    assert ask.physical is results[NO_LIST_MODEL_ID].model.physical
    assert len(ask.numeric_features) == 53
    assert len(fallback.numeric_features) == 68
    simple = query[["living_area", "listing_price"]]
    for model in (fallback, ask):
        assert np.isfinite(model.predict(simple)).all()
        single = model.predict(query.iloc[:1])
        np.testing.assert_allclose(single, model.predict(query)[:1])
    with pytest.raises(ValueError, match="positive listing_price"):
        ask.predict(query.assign(listing_price=0))


def test_no_ask_matrix_is_independent_of_all_asks(sales: pd.DataFrame) -> None:
    both = monthly_features(sales)
    hidden = monthly_features(sales.drop(columns="listing_price"), with_ask=False)
    pd.testing.assert_frame_equal(route_features(both, with_ask=False), hidden)
    assert route_features(both, with_ask=True).ask.gt(0).all()


def test_duplicate_is_chosen_before_coordinate_filter(sales: pd.DataFrame) -> None:
    event = sales.iloc[:1]
    raw = pd.concat([event.assign(latitude=np.nan), event.assign(listing_id="z"), sales.iloc[1:]])
    assert len(eligible_sales(raw, ORIGIN)) == len(sales) - 1
    # Without a known address, distinct listings at the same price must remain distinct.
    unknown = pd.concat([event, event, event.assign(listing_id="z")]).drop(columns="address")
    assert len(eligible_sales(unknown, ORIGIN)) == 2
