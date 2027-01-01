"""Contract checks for the optional local EVI scoring path."""

import asyncio
from typing import Any, ClassVar

import numpy as np
import pytest
from pydantic import ValidationError

import api_server as api
from estate_value_index.ml.valuation_policy import (
    confidence_grade,
    independent_value,
    limited_budget,
    listed_value,
    unusually_low,
)


def test_combination_and_boundaries() -> None:
    base = np.array([7e6, 8e6])
    other = np.array([8e6, 9e6])
    np.testing.assert_allclose(listed_value(base, other), [7.75e6, 8.75e6])
    np.testing.assert_allclose(
        independent_value(base, other, np.array([0.03, -0.07])), [7.5e6, 8.5e6 * np.exp(-0.04)]
    )
    assert not unusually_low(None, 8e6)
    assert not unusually_low(7.2e6, 8e6)
    assert unusually_low(7_199_999, 8e6)
    with pytest.raises(ValueError):
        unusually_low(0, 8e6)
    assert limited_budget(9e6, None)
    assert limited_budget(8.9e6, 7_500_001)
    assert not limited_budget(8.9e6, 7_500_000)
    assert confidence_grade(0.19, limited_location=False, limited_budget=False) == "high"
    assert confidence_grade(0.2, limited_location=False, limited_budget=False) == "medium"
    assert confidence_grade(0.19, limited_location=False, limited_budget=True) == "medium"
    assert confidence_grade(0.3, limited_location=False, limited_budget=False) == "low"
    assert confidence_grade(0.4, limited_location=True, limited_budget=True) == "unavailable"
    with pytest.raises(ValueError):
        confidence_grade(float("nan"), limited_location=True, limited_budget=False)


class Stub:
    fingerprints: ClassVar[dict[str, str]] = {"component": "0" * 64}

    def score(self, home: dict[str, Any], *, listed: bool) -> tuple[float, api.ValuationInsights]:
        assert listed == ("listing_price" in home)
        if listed:
            assert home["listing_price"] == 6e6
        return 7e6, api.ValuationInsights(
            recipe="neighbourhood-v1",
            as_of="2026-12-01",
            lower=6.4e6,
            upper=7.6e6,
            low_ask=listed,
            confidence="unavailable",
            limited_location=True,
            limited_budget=False,
            challenger_price=7.1e6 if listed else None,
        )


def test_local_recipe_uses_only_allowed_inputs(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(api.app.state, "neighbourhood_scorer", Stub(), raising=False)
    monkeypatch.setattr(
        api,
        "MODEL_CACHE",
        {key: {"model": object(), "path": None} for key in api.REQUIRED_MODEL_IDS},
    )
    for request in [
        api.PredictionRequest(living_area=60, listing_price=6e6),
        api.PredictionRequest(living_area=60),
        api.PredictionRequest(living_area=60, listing_price=6e6, model="no_list_price"),
    ]:
        response = asyncio.run(api.predict(request))
        assert response is not None
        info = response.valuation_insights
        assert info is not None
        assert response.predicted_price == 7e6
        assert response.estimate_range_factors is None
        assert info.low_ask == (request.listing_price is not None and request.model == "auto")
        assert info.challenger_price == (7.1e6 if info.low_ask else None)
        with pytest.raises(ValidationError):
            api.PredictionResponse.model_validate({**response.model_dump(), "predicted_price": 9e6})
        with pytest.raises(ValidationError):
            api.ValuationInsights.model_validate({**info.model_dump(), "confidence": "high"})


def test_trial_keeps_band_attached_to_reference(monkeypatch: pytest.MonkeyPatch) -> None:
    class Trial(Stub):
        recipe = "neighbourhood-v2"

        def score(
            self, home: dict[str, Any], *, listed: bool
        ) -> tuple[float, api.ValuationInsights]:
            assert not listed and "listing_price" not in home
            assert home.get("address") == "Fixture 4"
            return 8e6, api.ValuationInsights(
                recipe="neighbourhood-v2",
                as_of="2027-01-01",
                lower=6e6,
                upper=7.6e6,
                confidence="medium",
                limited_location=False,
                limited_budget=False,
                low_ask=False,
                challenger_price=None,
                comparison=api.ModelComparison(
                    reference_as_of="2026-12-01",
                    reference_price=7e6,
                    candidate_price=8e6,
                    independent_reference=7e6,
                    primary="candidate",
                    evidence=api.MatchEvidence(
                        matched_count=1.5,
                        mean_distance_m=300,
                        mean_age_days=120,
                        same_address_count=2,
                        same_street_count=4,
                        address_used=True,
                        coordinates_used=True,
                    ),
                ),
            )

    monkeypatch.setattr(api.app.state, "neighbourhood_scorer", Trial(), raising=False)
    monkeypatch.setattr(
        api,
        "MODEL_CACHE",
        {key: {"model": object(), "path": None} for key in api.REQUIRED_MODEL_IDS},
    )
    request = api.PredictionRequest(
        living_area=60,
        latitude=59.32,
        longitude=18.07,
        address="Fixture 4",
        listing_price=6e6,
        model="no_list_price",
    )
    response = asyncio.run(api.predict(request))
    assert response is not None
    assert "Fixture 4" not in response.model_dump_json()
    assert response.predicted_price == 8e6
    for changes in [{"requires_listing_price": True}, {"predicted_price": 7e6}]:
        with pytest.raises(ValidationError):
            api.PredictionResponse.model_validate({**response.model_dump(), **changes})
    bad = response.model_dump()
    bad["valuation_insights"]["comparison"]["evidence"]["address_used"] = False
    with pytest.raises(ValidationError):
        api.PredictionResponse.model_validate(bad)
