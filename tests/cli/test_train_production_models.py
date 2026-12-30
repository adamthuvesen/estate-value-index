from types import SimpleNamespace

import pandas as pd
import pytest

from estate_value_index.cli import train_production_models
from estate_value_index.ml import production_models
from estate_value_index.model_artifacts import LISTING_MODEL_ID, NO_LIST_MODEL_ID


def test_local_training_cli_requests_both_production_models(monkeypatch, tmp_path, capsys) -> None:
    raw_frame = pd.DataFrame({"listing_id": ["one"]})
    captured = {}

    monkeypatch.setattr(
        production_models,
        "load_raw_training_frame",
        lambda **kwargs: raw_frame,
    )

    def fake_train(**kwargs):
        captured.update(kwargs)
        result = SimpleNamespace(
            metrics={"heldout": {"mae": 1.0, "mape": 0.02, "within_10_pct": 3.0}},
            artifact_paths={},
        )
        return {NO_LIST_MODEL_ID: result, LISTING_MODEL_ID: result}

    monkeypatch.setattr(
        production_models,
        "train_and_persist_production_models",
        fake_train,
    )

    exit_code = train_production_models.main(
        [
            "--data-source",
            "json",
            "--data-file",
            "listings.jsonl",
            "--model-dir",
            str(tmp_path),
            "--as-of",
            "2026-03-01",
            "--holdout-months",
            "6",
            "--tune",
        ]
    )

    assert exit_code == 0
    assert "MAPE 2.00%" in capsys.readouterr().out
    assert captured["as_of"] == "2026-03-01"
    assert captured["raw_frame"] is raw_frame
    assert captured["model_dir"] == tmp_path
    assert captured["holdout_months"] == 6
    assert captured["tune"] is True
    assert captured["approved"] is False
    assert [spec.model_id for spec in captured["specs"]] == [NO_LIST_MODEL_ID, LISTING_MODEL_ID]


def test_approved_flag_is_forwarded_to_training(monkeypatch, tmp_path) -> None:
    captured = {}

    def fake_train(**kwargs):
        captured.update(kwargs)
        raise SystemExit(0)

    monkeypatch.setattr(train_production_models, "train_from_data_source", fake_train)

    with pytest.raises(SystemExit):
        train_production_models.main(["--model-dir", str(tmp_path), "--approved"])

    assert captured["approved"] is True
