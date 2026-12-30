"""Offline replay of a local sold export against a previously eligible archive.

Run from repository root with uv run python scripts/sold_replay.py OLD.jsonl NEW.json.
Writes private tables under docs/internal. Never imports current listings.
"""

import json
import os
import re
import sys
from pathlib import Path
from typing import Any

import pandas as pd

from estate_value_index.areas import clean_area_name
from estate_value_index.ml import monthly as v

OUT = Path("docs/internal")
FIELDS = [
    "listing_id",
    "sold_date",
    "sold_price",
    "municipality",
    "area",
    "address",
    "living_area",
    "rooms",
    "floor",
    "monthly_fee",
    "construction_year",
    "elevator",
    "balcony",
    "latitude",
    "longitude",
    "listing_price",
    "property_type",
]


def key(frame: pd.DataFrame) -> pd.Series:
    return (
        frame.municipality.str.strip().str.casefold()
        + "|"
        + frame.address.str.casefold().str.split().str.join(" ")
    )


def coordinates(old: pd.DataFrame, query: pd.DataFrame) -> pd.DataFrame:
    # Freeze this lookup before the first holdout, even for later months.
    reference = old.assign(key=key(old))
    grouped = reference.groupby("key")[["latitude", "longitude"]]
    spread = grouped.max() - grouped.min()
    stable = grouped.median().loc[(spread.latitude <= 0.001) & (spread.longitude <= 0.002)]
    return query.join(stable, on="key")


def require(condition: object, reason: str) -> None:
    if not condition:
        raise ValueError(reason)


def parse(payload: dict[str, Any]) -> pd.DataFrame:
    rows = pd.DataFrame(payload["listings"])
    require(len(rows) == sum(w["exported"] for w in payload["windows"]), "Window totals disagree")
    require(not rows.duplicated(["url", "date"]).any(), "Duplicate card")
    require(
        (rows.windowStart.le(rows.date) & rows.date.le(rows.windowEnd)).all(), "Invalid date window"
    )
    require(rows.priceSek.gt(0).all() and rows.areaM2.gt(0).all(), "Nonpositive price or area")
    require(
        (rows.priceSek / rows.areaM2 - rows.pricePerM2).abs().le(50.01).all(),
        "Inconsistent unit price",
    )
    f = rows.loc[rows.priceType.eq("Slutpris") & rows.location.str.startswith("Lägenhet · ")].copy()
    detail = f.detail.map(
        lambda item: item.get("text", "") if isinstance(item, dict) else ""
    ).str.replace("\xa0", " ")
    date = detail.str.extract(r"Såld eller borttagen (\d{4}-\d\d-\d\d)")[0]

    def money(pattern: str) -> pd.Series:
        return pd.to_numeric(detail.str.extract(pattern, flags=re.I)[0].str.replace(" ", ""))

    matched = date.eq(f.date) & money(r"Slutpriset blev ([\d ]+) kr").eq(f.priceSek)
    # A reused URL may describe a later sale. Keep only the original card in that case.
    df = pd.DataFrame(
        {
            "listing_id": f.url.str.split("/").str[-1],
            "address": f.address,
            "area": f.location.map(clean_area_name),
            "municipality": f.location.str.split(" · ").str[-1],
            "property_type": "Lägenhet",
            "sold_date": pd.to_datetime(f.date),
            "sold_price": f.priceSek,
            "living_area": f.areaM2,
            "rooms": f.rooms,
            "floor": f.floor,
            "monthly_fee": f.feeSekMonth.where(matched & f.feeSekMonth.gt(0)),
            "construction_year": f.buildYear.where(matched),
            "listing_price": money(r"utropspriset var ([\d ]+) kr").where(matched),
            "balcony": detail.str.contains(r"(?m)^Balkong$")
            .where(matched, False)
            .map({True: True}),
            "elevator": detail.str.contains(r"(?m)^Hiss$").where(matched, False).map({True: True}),
            "matched": matched,
            "first": detail.str.contains("Första utropspriset") & matched,
            "unit": detail.str.extract(r"Lägenhetsnumret är (\d+)")[0].where(matched),
        }
    )
    df["key"] = key(df)
    # Distinct floors or fees can distinguish simultaneous sales at one address.
    event = ["key", "sold_date", "sold_price", "living_area", "rooms", "floor", "monthly_fee"]
    require(
        df.groupby(event, dropna=False).unit.nunique().max() <= 1,
        "Distinct unit numbers require review",
    )
    df = df.sort_values(["matched", "listing_price", "unit"], ascending=False, na_position="last")
    df["repeat"] = df.duplicated(event)
    return df.drop(columns="unit")


def merge(old: pd.DataFrame, payload: dict[str, Any]) -> tuple[pd.DataFrame, pd.DataFrame]:
    new = parse(payload)
    start = new.sold_date.min().replace(day=1)
    new = coordinates(old[old.sold_date < start - v.LAG], new)
    prior = old.assign(key=key(old))
    keys = ["key", "sold_date", "living_area"]

    def seen(cols: list[str]):
        return pd.MultiIndex.from_frame(new[cols]).isin(pd.MultiIndex.from_frame(prior[cols]))

    new["overlap"] = seen([*keys, "sold_price"])
    new["conflict"] = seen(keys) & ~new.overlap
    new["prior_id"] = new.listing_id.isin(old.listing_id)
    new["add"] = ~(new.repeat | new.overlap | new.conflict | new.prior_id)
    # Preserve unlocated sales for evaluation. Training requires reliable coordinates.
    new["train"] = new["add"] & new.latitude.notna()
    expanded = pd.concat([old, new.loc[new.train, FIELDS]], ignore_index=True)
    expanded = expanded.sort_values(["sold_date", "listing_id"]).reset_index(drop=True)
    return new, expanded


if __name__ == "__main__":
    os.umask(0o077)
    OUT.mkdir(parents=True, exist_ok=True)
    with sys.stdin if sys.argv[1] == "-" else Path(sys.argv[1]).open() as source:
        original = v.eligible_sales(
            pd.DataFrame.from_records((json.loads(line) for line in source), columns=FIELDS),
            pd.Timestamp("2026-09-01"),
        )
    payload = json.loads(Path(sys.argv[2]).read_bytes())
    if original.sold_date.max() > pd.Timestamp("2026-07-06"):
        raise ValueError("Expected the July 6 baseline archive")
    fresh, combined = merge(original, payload)
    if not fresh.sold_date.between("2026-07-01", "2026-12-31").all():
        raise ValueError("Expected H2 2026 sales")
    for name, table in [("original", original), ("fresh", fresh), ("expanded", combined)]:
        table.to_pickle(OUT / (name + ".pkl"))
