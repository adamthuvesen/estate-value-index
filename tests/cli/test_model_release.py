from __future__ import annotations

import json
from pathlib import Path

import pytest

from estate_value_index.cli.model_release import check_main
from estate_value_index.model_artifacts import (
    LISTING_MODEL_ID,
    PRODUCTION_MODEL_IDS,
    installed_package_version,
    production_artifact_names,
)


@pytest.fixture
def pair(tmp_path: Path) -> Path:
    for route in PRODUCTION_MODEL_IDS:
        metrics = {
            "model_id": route,
            "requires_listing_price": route == LISTING_MODEL_ID,
            "median_ape": 0.08,
            "package_version": installed_package_version(),
            "commit_sha": "a" * 40,
            "data_fingerprint": {"rows": 200, "sha256": "b" * 64, "max_sold_date": "2026-01-01"},
        }
        (tmp_path / production_artifact_names(route).metrics).write_text(json.dumps(metrics))
    return tmp_path


def test_both_routes_must_meet_the_limit(pair: Path) -> None:
    args = ["--model-dir", str(pair), "--max-median-ape"]
    assert check_main([*args, "0.08"]) == 0
    for limit in ("0.07", "nan", "inf", "1"):
        assert check_main([*args, limit]) == 1


@pytest.mark.parametrize("route", PRODUCTION_MODEL_IDS)
def test_missing_or_unreadable_route_fails(pair: Path, route: str) -> None:
    file = pair / production_artifact_names(route).metrics
    file.unlink()
    assert check_main(["--model-dir", str(pair)]) == 1
    file.write_text("{")
    assert check_main(["--model-dir", str(pair)]) == 1


@pytest.mark.parametrize(
    "change",
    [{"median_ape": m} for m in (None, False, -0.1, float("nan"), 0.09)]
    + [
        {"model_id": "no_list_price"},
        {"requires_listing_price": False},
        {"package_version": "old"},
        {"commit_sha": "c" * 40},
        {"data_fingerprint": {}},
        {"data_fingerprint": {"rows": 199, "sha256": "b" * 64, "max_sold_date": "2026-01-01"}},
    ],
)
def test_bad_second_model_fails_closed(
    pair: Path, change: dict[str, object], capsys: pytest.CaptureFixture[str]
) -> None:
    file = pair / production_artifact_names(LISTING_MODEL_ID).metrics
    file.write_text(json.dumps(json.loads(file.read_text()) | change))
    assert check_main(["--model-dir", str(pair), "--max-median-ape", "0.08"]) == 1
    assert LISTING_MODEL_ID in capsys.readouterr().err
