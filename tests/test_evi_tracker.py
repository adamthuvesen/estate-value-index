"""Private tracker contract, using only invented local responses."""

import json
import sqlite3
from contextlib import closing
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest

from scripts import evi_tracker as tracker

URL = "https://www.booli.se/annons/42"
DATE = "2024-01-01"
COMPONENTS = dict.fromkeys(["independent_xgb", "listed_stack", "spatial_reference"], "c" * 64)
MODELS = {key: {"sha256": "d" * 64} for key in ["no_list_price", "with_list_price"]}
SALE = {
    "listing_url": URL,
    "sale_id": "sale1",
    "price_type": "Slutpris",
    "sold_price": 7_000_000,
    "sold_date": "2024-01-05",
    "address": "Fixture 1",
    "living_area": 60,
    "rooms": 2,
}


class Local:
    def __init__(self, path: Path):
        self.root = path
        self.snapshot = path / "active.json"
        self.calls: list[str] = []
        self.bad_release = False
        self.ask: int | None = 6_000_000
        self.price = 7_800_000
        self.fingerprint = "c"

    def run(self) -> dict[str, Any]:
        self.snapshot.write_text(
            json.dumps(
                {
                    "listings": [
                        {
                            "url": URL,
                            "kind": "annons",
                            "id": "42",
                            "address": "Fixture 1",
                            "type": "Lägenhet",
                            "city": "Stockholm",
                            "neighborhood": "Example",
                            "areaMinM2": 60,
                            "areaMaxM2": 60,
                            "roomsMin": 2,
                            "roomsMax": 2,
                            "priceMinSek": self.ask,
                            "priceMaxSek": self.ask,
                        }
                    ]
                }
            )
        )
        return tracker.scan(self.root, self.fetch, self.snapshot)

    def settle(self, *sales: dict[str, Any]) -> dict[str, Any]:
        (self.root / "incoming" / "sales.json").write_text(json.dumps(sales))
        return self.run()["summary"]

    def fetch(self, endpoint: str, body: dict[str, Any] | None) -> dict[str, Any]:
        release = "neighbourhood-v2"
        hashes = {**COMPONENTS, "independent_xgb": self.fingerprint * 64}
        if endpoint == "health":
            return {
                "status": "healthy",
                "mode": "local neighbourhood",
                "valuation_recipe": release,
                "component_sha256": hashes,
                "models": MODELS,
            }
        assert body is not None
        if endpoint == "listings":
            inputs = {
                "listing_id": "42",
                "listing_price": "" if self.ask is None else str(self.ask),
                "living_area": "60",
                "rooms": "2",
            }
            rows = (
                []
                if (body["scope"] == "profile" and not self.ask)
                else [
                    {
                        "input": inputs,
                        "url": URL,
                        "stage": "For sale",
                        "date": DATE,
                        "name": "Fixture 1",
                    }
                ]
            )
            return {
                "date": DATE,
                "items": rows,
                "page": 1,
                "pages": 1,
                "count": 1,
                "total": len(rows),
            }
        assert endpoint == "predict"
        model = body["model"]
        self.calls.append(model)
        listed = model == "with_list_price"
        if listed:
            assert body["listing_price"] == self.ask and self.ask
        else:
            assert "listing_price" not in body
        comparison = {
            "reference_price": self.price,
            "candidate_price": self.price - 100000,
            "independent_reference": self.price,
            "primary": "reference",
            "reference_as_of": DATE,
        }
        return {
            "listing_id": "42",
            "input_data": body,
            "requires_listing_price": listed,
            "model_id": model,
            "model_used": release,
            "predicted_price": self.price,
            "artifact": MODELS[model],
            "component_sha256": {} if self.bad_release else hashes,
            "valuation_insights": {
                "recipe": release,
                "comparison": comparison,
                "as_of": DATE,
                "lower": 6000000,
                "upper": 9000000,
                "confidence": "medium",
            },
        }


@pytest.fixture
def local(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Local:
    monkeypatch.setattr(tracker, "now", lambda: datetime(2024, 1, 1, 23, 30, tzinfo=UTC))
    return Local(tmp_path)


def test_repeated_scans_freeze_first_points_and_allow_revisions(
    local: Local, monkeypatch: pytest.MonkeyPatch
) -> None:
    first = local.run()
    assert first["summary"]["pending"] == 1 and first["summary"]["independent"]["mae"] is None
    assert "Fixture" not in json.dumps(first)
    assert local.run() == first and local.calls == ["no_list_price", "with_list_price"]
    local.ask = 5_900_000
    local.price = 7_010_000
    rev = local.run()["listings"]["42"]
    assert rev["firstAsk"] == 6_000_000 and rev["ask"] == local.ask and rev["revisions"] == 2
    local.fingerprint = "e"
    assert local.run()["listings"]["42"]["revisions"] == 3
    with (
        closing(sqlite3.connect(local.root / "tracker.sqlite3")) as db,
        pytest.raises(sqlite3.IntegrityError),
    ):
        db.execute("DELETE FROM forecasts")
    monkeypatch.setattr(tracker, "now", lambda: datetime(2024, 1, 8, tzinfo=UTC))
    stats = local.settle(SALE, SALE)
    assert stats["settled"] == 1 and stats["active"] == 0 and stats["pending"] == 0
    assert stats["profile"]["listed"] == {
        "mae": 800000,
        "referenceMae": 800000,
        "candidateMae": 700000,
        "high": 1,
        "n": 1,
    }
    assert local.settle(SALE) == stats
    assert local.settle({**SALE, "sold_price": 6_950_000})["excluded"] == 1


def test_missing_ask_and_late_ask_do_not_leak(
    local: Local, monkeypatch: pytest.MonkeyPatch
) -> None:
    local.ask = None
    home = local.run()["listings"]["42"]
    assert home["listed"] is None and home["ask"] is None and local.calls == ["no_list_price"]
    monkeypatch.setattr(tracker, "now", lambda: datetime(2024, 1, 5, 8, tzinfo=UTC))
    local.ask = 6_400_000
    assert local.run()["listings"]["42"]["firstAsk"] == local.ask
    scores = local.settle(SALE)
    assert scores["independent"]["n"] == 1 and scores["listed"]["n"] == 0
    assert scores["profile"]["independent"]["n"] == 0


@pytest.mark.parametrize(
    "change",
    [
        {"sold_date": "2024-01-02"},
        {"sold_date": DATE},
        {"address": "Fixture 2"},
        {"living_area": 62},
    ],
)
def test_same_stockholm_day_or_conflicting_unit_excluded(
    local: Local, change: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    local.run()
    monkeypatch.setattr(tracker, "now", lambda: datetime(2024, 1, 8, tzinfo=UTC))
    result = local.settle({**SALE, **change})
    assert result["settled"] == 0 and result["excluded"] == 1


def test_wrong_namespace_and_reused_transaction_never_match(
    local: Local, monkeypatch: pytest.MonkeyPatch
) -> None:
    local.run()
    monkeypatch.setattr(tracker, "now", lambda: datetime(2024, 1, 8, tzinfo=UTC))
    stats = local.settle({**SALE, "listing_url": URL.replace("annons", "bostad")})
    assert stats["unmatched"] == 1 and stats["pending"] == 1
    assert local.settle(SALE)["excluded"] == 1


def test_rejects_bad_ask_release_and_invalid_sale_without_replacing_projection(
    local: Local,
) -> None:
    original = local.run()
    local.ask = 0
    with pytest.raises(ValueError):
        local.run()
    local.ask = 6_200_000
    local.bad_release = True
    with pytest.raises(ValueError, match="Model changed"):
        local.run()
    with pytest.raises(ValueError, match="Confirmed"):
        local.settle({**SALE, "price_type": "Bud"})
    with pytest.raises(ValueError, match="Invalid observation date"):
        local.settle(SALE)
    assert json.loads((local.root / "current.json").read_text()) == original


def test_will_not_label_stale_forecasts_with_a_new_snapshot(local: Local) -> None:
    original = local.run()
    raw = json.loads(local.snapshot.read_text())
    raw["listings"].append({**raw["listings"][0], "url": URL.replace("42", "43"), "id": "43"})
    local.snapshot.write_text(json.dumps(raw))
    with pytest.raises(ValueError, match="membership"):
        tracker.scan(local.root, local.fetch, local.snapshot)
    assert json.loads((local.root / "current.json").read_text()) == original


def test_repeated_discovery_after_archived_sale_is_not_a_forecast(
    local: Local, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(tracker, "now", lambda: datetime(2024, 1, 6, tzinfo=UTC))
    (local.root / "incoming").mkdir()
    summary = local.settle(SALE)
    assert summary["tracked"] == 0 and summary["unmatched"] == 1 and not local.calls


@pytest.mark.parametrize("difference,flagged", [(500000, True), (499999, False), (-600000, False)])
def test_review_only_uses_the_paired_first_priced_forecast(
    local: Local, monkeypatch: pytest.MonkeyPatch, difference: int, flagged: bool
) -> None:
    local.ask = None
    local.price = 8_800_000
    local.run()
    original = local.fetch
    local.price = 7_800_000
    local.ask = 6_800_000

    def paired(endpoint: str, body: dict[str, Any] | None) -> dict[str, Any]:
        response = original(endpoint, body)
        if endpoint == "predict" and body and body["model"] == "with_list_price":
            response["predicted_price"] -= difference
            response["valuation_insights"]["comparison"]["reference_price"] -= difference
        return response

    monkeypatch.setattr(local, "fetch", paired)
    local.run()
    monkeypatch.setattr(local, "fetch", original)
    local.ask = 6_500_000
    local.run()
    monkeypatch.setattr(tracker, "now", lambda: datetime(2024, 1, 7, tzinfo=UTC))
    result = local.settle(SALE)
    assert result["profileGap"]["n"] == int(flagged)
    assert result["profileOther"]["n"] == int(not flagged)


def test_catalogue_and_settlement_preserve_url_namespace(
    local: Local, monkeypatch: pytest.MonkeyPatch
) -> None:
    local.run()
    original = json.loads(local.snapshot.read_text())["listings"][0]
    other = {
        **original,
        "url": URL.replace("annons", "bostad"),
        "kind": "bostad",
        "address": "Fixture 2",
    }
    local.snapshot.write_text(json.dumps({"listings": [original, other]}))
    scored = []

    def fetch(endpoint: str, body: dict[str, Any] | None) -> dict[str, Any]:
        response = local.fetch(endpoint, body)
        if endpoint == "listings":
            row = response["items"][0]
            response["items"].append({**row, "url": other["url"], "name": other["address"]})
            response.update(total=2, count=2)
        elif endpoint == "predict":
            assert body is not None
            scored.append(body["listing_url"])
        return response

    def scan() -> dict[str, Any]:
        return tracker.scan(local.root, fetch, local.snapshot)

    both = scan()
    assert set(both["listings"]) == {URL, other["url"]}
    assert scored == [other["url"], other["url"]]  # No duplicate forecast for the original.
    monkeypatch.setattr(tracker, "now", lambda: datetime(2024, 1, 6, tzinfo=UTC))
    (local.root / "incoming" / "sale.json").write_text(json.dumps([SALE]))
    after = scan()
    assert set(after["listings"]) == {other["url"]}
    assert after["summary"]["settled"] == after["summary"]["pending"] == 1
