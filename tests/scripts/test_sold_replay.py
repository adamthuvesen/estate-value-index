"""Synthetic local sale cards only."""

import pandas as pd
import pytest

from scripts.sold_replay import merge, parse


def card(i, **updates):
    return {
        "url": f"https://example.invalid/{i}",
        "date": "2026-07-14",
        "windowStart": "2026-07-01",
        "windowEnd": "2026-07-31",
        "address": "Example 1",
        "priceType": "Slutpris",
        "priceSek": 5000000,
        "areaM2": 50,
        "rooms": 2,
        "pricePerM2": 100000,
        "floor": 1,
        "location": "Lägenhet · Vasastan · Stockholm",
        "buildYear": 1910,
        "feeSekMonth": 2222,
        "detail": {
            "text": "Såld eller borttagen 2026-07-14\nSlutpriset blev 5 000 000 kr\nFörsta utropspriset var 4 800 000 kr\nHiss"
        },
        **updates,
    }


def export(*rows):
    return {"listings": list(rows), "windows": [{"exported": len(rows)}]}


def test_identity_and_late_detail():
    df = parse(
        export(
            card(1),
            card(2),
            card(3, floor=2),
            card(4, priceType="Sista bud"),
            card(
                5,
                floor=3,
                detail={
                    "text": "Såld eller borttagen 2026-09-10\nSlutpriset blev 5 000 000 kr\nUtropspriset var 4 000 000 kr"
                },
            ),
        )
    )
    assert len(df) == 4
    assert df.repeat.sum() == 1
    assert df.loc[0, "listing_price"] == 4800000
    assert (
        df.loc[4][["listing_price", "monthly_fee", "construction_year", "elevator"]]
        .isna()
        .to_numpy()
        .all()
    )


def test_overlap_and_coordinates_use_history_only():
    old = parse(export(card(1), card(2, address="Example 2"))).assign(latitude=59.3, longitude=18.0)
    old.loc[1, "sold_date"] = pd.Timestamp("2026-06-25")
    df, _ = merge(old, export(card(3), card(4, address="Example 2")))
    assert df.loc[0, "overlap"]
    assert df.loc[1, "add"] and not df.loc[1, "train"]


def test_reject_inconsistent_cards():
    with pytest.raises(ValueError, match="unit price"):
        parse(export(card(1, pricePerM2=500)))


def test_snapshot_keeps_simultaneous_units_and_rejects_corruption(tmp_path):
    import json

    from scripts.local_sales import install
    from scripts.sold_replay import FIELDS

    events = parse(export(card(1), card(2, floor=2))).assign(latitude=59.3, longitude=18.0)
    sales = events[FIELDS].sort_values("listing_id").reset_index(drop=True)
    path = install(sales, tmp_path, {})
    records = json.loads(path.read_bytes())
    assert len(records) == 2
    assert "address" not in records[0]
    assert install(sales, tmp_path, {}) == path
    path.write_text("[]")
    with pytest.raises(ValueError, match="does not match"):
        install(sales, tmp_path, {})


def test_snapshot_retains_unlocated_cases_for_evaluation(tmp_path):
    import json

    from scripts.local_sales import install
    from scripts.sold_replay import FIELDS

    events = parse(export(card(1), card(2, floor=2))).assign(
        latitude=[59.3, float("nan")], longitude=[18.0, float("nan")]
    )
    path = install(events[FIELDS].reset_index(drop=True), tmp_path, {})
    manifest = json.loads((path.parent / "manifest.json").read_text())
    assert manifest["rows"] == 2
    assert manifest["training_candidates"] == 1


def test_recent_window_follows_dates_across_years_and_ignores_origin():
    from scripts.score_sold import recent_sales

    rows = pd.DataFrame(
        {
            "sold_date": pd.to_datetime(["2027-02-02", "2026-08-31", "2026-09-01", "2026-09-01"]),
            "source_batch": ["a", "b", "a", "b"],
        }
    )
    assert recent_sales(rows).index.tolist() == [0, 2, 3]
    rows.loc[0, "sold_date"] = pd.Timestamp("2027-03-01")
    assert recent_sales(rows.drop(columns="source_batch")).index.tolist() == [0]
    with pytest.raises(ValueError):
        recent_sales(rows, 0)
