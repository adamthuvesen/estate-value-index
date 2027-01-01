"""Test market normalized target inference for saved tiered models."""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from estate_value_index.ml.market_normalized_target import (
    blend_market_predictions,
    denormalize_market_predictions,
)


def test_denormalize_market_predictions_uses_fallback_for_missing_index() -> None:
    prices = denormalize_market_predictions(
        np.array([5_000_000.0, 6_000_000.0, 7_000_000.0]),
        pd.Series([100_000.0, np.nan, 0.0]),
        reference_index=100_000.0,
        fallback_predictions=np.array([4_900_000.0, 5_500_000.0, 6_000_000.0]),
    )

    assert prices.tolist() == [5_000_000.0, 5_500_000.0, 6_000_000.0]


def test_blend_market_predictions_rejects_bad_weight() -> None:
    with pytest.raises(ValueError, match="normalized_weight"):
        blend_market_predictions(np.array([1.0]), np.array([2.0]), normalized_weight=1.5)
