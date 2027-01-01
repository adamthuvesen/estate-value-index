"""Opt-in checks for an existing release. No training or network access."""

import hashlib
import json
import math
import os
from pathlib import Path

import pytest

from estate_value_index.cli.model_release import check_main
from estate_value_index.model_artifacts import PRODUCTION_MODEL_IDS, production_artifact_names

pytestmark = pytest.mark.integration


@pytest.fixture(scope="module")
def models() -> Path:
    if os.getenv("RUN_MODEL_REGRESSION") != "1":
        pytest.skip("Set RUN_MODEL_REGRESSION=1 to validate external model artifacts")
    return Path(os.getenv("EVI_TEST_MODEL_DIR") or Path(__file__).parents[1] / "web/models")


def test_release_quality(models: Path) -> None:
    assert check_main(["--model-dir", str(models)]) == 0


@pytest.mark.parametrize("route", PRODUCTION_MODEL_IDS)
def test_complete_model(models: Path, route: str) -> None:
    names = production_artifact_names(route)
    for name in names.files:
        assert (models / name).is_file(), name
    with (models / names.model).open("rb") as model:
        digest = hashlib.file_digest(model, "sha256").hexdigest()
    assert digest == (models / names.sidecar).read_text().split()[0]
    metrics = json.loads((models / names.metrics).read_text())
    for key in ("mae", "rmse", "within_10_pct", "within_20_pct"):
        assert math.isfinite(metrics[key]) and metrics[key] >= 0
    assert metrics["within_10_pct"] <= metrics["within_20_pct"] <= 100


def test_optional_baseline(models: Path) -> None:
    baseline = models / "baseline_metrics.json"
    if not baseline.exists():
        pytest.skip("No optional baseline_metrics.json")
    value = json.loads(baseline.read_text())["median_ape"]
    assert math.isfinite(value) and value >= 0
