"""Frozen neighbourhood recipe and interpretation of its historical-error estimates."""

from math import isfinite
from typing import Literal

import numpy as np
from numpy.typing import NDArray

Confidence = Literal["unavailable", "high", "medium", "low"]


def independent_value(
    regular: NDArray[np.float64],
    profile: NDArray[np.float64],
    log_correction: NDArray[np.float64],
) -> NDArray[np.float64]:
    """Apply the bounded downward adjustment to two index-adjusted independent estimates."""
    return (regular + profile) * 0.5 * np.exp(np.clip(log_correction, -0.04, 0.0))


def listed_value(
    regular: NDArray[np.float64], neighbourhood: NDArray[np.float64]
) -> NDArray[np.float64]:
    """Use only the two primary listed estimates, never the premium experiment."""
    return 0.25 * regular + 0.75 * neighbourhood


def confidence_grade(risk: float, *, limited_location: bool, limited_budget: bool) -> Confidence:
    """Rank the risk of missing by more than 500k SEK in either direction."""
    if not 0 <= risk <= 1:
        raise ValueError("Invalid error risk")
    if limited_location:
        return "unavailable"
    if risk >= 0.30:
        return "low"
    if risk >= 0.20 or limited_budget:
        return "medium"
    return "high"


def limited_budget(upper: float, ask: float | None) -> bool:
    """Be cautious when the range reaches the sales ceiling or the ask is near it."""
    return upper >= 9_000_000 or (ask is not None and ask > 7_500_000)


def unusually_low(ask: float | None, independent: float) -> bool:
    """Compare only genuine advertised prices to the ask-free model."""
    if ask is None:
        return False
    if not (isfinite(ask) and isfinite(independent) and ask > 0 and independent > 0):
        raise ValueError("Invalid asking price or independent valuation")
    return ask / independent < 0.9
