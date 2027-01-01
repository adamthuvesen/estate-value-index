"""Immutable local EVI register. The caller supplies verified local API access.

Only the first timestamped forecast on each route can enter its benchmark.
Snapshots are observations, never evidence that a forecast existed on the
catalogue date. A confirmed sale needs the original listing URL, a unique
transaction ID and consistent property characteristics. Nothing is joined on
an address alone. Keep the database, incoming files and derived view private.
"""

from __future__ import annotations

import hashlib
import json
import math
import re
import sqlite3
import tempfile
from collections.abc import Callable
from contextlib import closing
from datetime import UTC, date, datetime
from pathlib import Path
from statistics import mean
from typing import Any
from zoneinfo import ZoneInfo

type Record = dict[str, Any]
type LocalAPI = Callable[[str, Record | None], Record]
STOCKHOLM = ZoneInfo("Europe/Stockholm")
SCHEMA = """
CREATE TABLE IF NOT EXISTS forecasts(
  seq INTEGER PRIMARY KEY,
  subject TEXT NOT NULL, building TEXT NOT NULL, revision TEXT NOT NULL,
  observed_at TEXT NOT NULL, document TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS history ON forecasts(subject,seq);
CREATE TABLE IF NOT EXISTS sales(
  subject TEXT NOT NULL, transaction_id TEXT NOT NULL,
  received_at TEXT NOT NULL, outcome TEXT NOT NULL UNIQUE
);
CREATE TRIGGER IF NOT EXISTS frozen_points BEFORE UPDATE ON forecasts
  BEGIN SELECT RAISE(ABORT,'Immutable forecast'); END;
CREATE TRIGGER IF NOT EXISTS retain_points BEFORE DELETE ON forecasts
  BEGIN SELECT RAISE(ABORT,'Immutable forecast'); END;
CREATE TRIGGER IF NOT EXISTS frozen_outcomes BEFORE UPDATE ON sales
  BEGIN SELECT RAISE(ABORT,'Immutable outcome'); END;
CREATE TRIGGER IF NOT EXISTS retain_outcomes BEFORE DELETE ON sales
  BEGIN SELECT RAISE(ABORT,'Immutable outcome'); END;
"""


def require(condition: object, reason: str) -> None:
    if not condition:
        raise ValueError(reason)


def encode(data: object) -> str:
    return json.dumps(data, sort_keys=True, allow_nan=False, separators=(",", ":"))


def digest(data: object) -> str:
    return hashlib.sha256(encode(data).encode()).hexdigest()


def now() -> datetime:
    return datetime.now(UTC)


def day(value: str) -> date:
    result = date.fromisoformat(value)
    require(
        result.isoformat() == value and result <= now().astimezone(STOCKHOLM).date(),
        "Invalid observation date",
    )
    return result


def number(value: Any) -> float:
    require(type(value) in (float, int, str), "Missing numeric input")
    n = float(value)
    require(math.isfinite(n) and n > 0, "Invalid numeric input")
    return n


def building(address: Any, size: Any, rooms: Any) -> str:
    require(isinstance(address, str) and address.strip(), "Missing address")
    return digest([" ".join(address.casefold().split()), number(size), number(rooms)])


def subject(url: str) -> str:
    require(
        re.fullmatch(r"https://www\.booli\.se/(?:annons|bostad)/[0-9]+", url), "Invalid listing URL"
    )
    return url.removeprefix("https://www.booli.se/")


def catalogue(api: LocalAPI) -> tuple[str, dict[str, Record]]:
    homes: dict[str, Record] = {}
    snapshot = ""
    for scope in ("all", "profile"):
        page = 1
        seen: set[str] = set()
        while True:
            batch = api("listings", {"scope": scope, "page": page})
            snapshot = snapshot or batch["date"]
            require(
                batch["date"] == snapshot and page == batch["page"] <= batch["pages"],
                "Mixed catalogue",
            )
            for home in batch["items"]:
                key = subject(home["url"])
                require(
                    home["date"] == snapshot
                    and key not in seen
                    and key.split("/")[1] == home["input"]["listing_id"],
                    "Ambiguous listing",
                )
                seen.add(key)
                if scope == "all":
                    homes[key] = {**home, "profile": False}
                else:
                    require(
                        key in homes and homes[key]["input"] == home["input"],
                        "Mixed profile",
                    )
                    homes[key]["profile"] = True
            if page == batch["pages"]:
                break
            page += 1
        require(
            len(seen) == batch["total"] and len(homes) == batch["count"] and len(homes) > 0,
            "Incomplete catalogue",
        )
    day(snapshot)
    return snapshot, homes


def release(api: LocalAPI) -> Record:
    h = api("health", None)
    require(
        h["status"] == "healthy"
        and h["mode"] == "local neighbourhood"
        and h["valuation_recipe"] == "neighbourhood-v2",
        "Unexpected service",
    )
    hashes = h["component_sha256"]
    require(
        {"independent_xgb", "listed_stack", "spatial_reference"} <= hashes.keys(),
        "Missing component",
    )
    for value in [
        *hashes.values(),
        h["models"]["no_list_price"]["sha256"],
        h["models"]["with_list_price"]["sha256"],
    ]:
        require(re.fullmatch("[0-9a-f]{64}", value), "Missing model fingerprint")
    return {"recipe": h["valuation_recipe"], "components": hashes, "models": h["models"]}


def predict(
    api: LocalAPI, version: Record, inputs: Record, ask: float | None, blind: float | None = None
) -> Record:
    route = "no_list_price" if ask is None else "with_list_price"
    payload = {k: v for k, v in inputs.items() if k != "listing_price"}
    payload["model"] = route
    if ask is not None:
        payload["listing_price"] = ask
    result = api("predict", payload)
    info = result["valuation_insights"]
    c = info["comparison"]
    require(
        result["listing_id"] == inputs["listing_id"]
        and result["model_id"] == route
        and result["requires_listing_price"] is (ask is not None)
        and result["input_data"].get("listing_price") == ask,
        "Mismatched valuation route",
    )
    require(
        result["artifact"] == version["models"][route]
        and result["component_sha256"] == version["components"]
        and result["model_used"] == version["recipe"] == info["recipe"],
        "Model changed during scan",
    )
    require(day(c["reference_as_of"]) <= day(info["as_of"]), "Mixed model dates")
    require(info["confidence"] in ("high", "medium", "low", "unavailable"), "Unknown confidence")
    require(ask is None or c["primary"] == "reference", "Listed specialist must remain secondary")
    ref = number(c["reference_price"])
    candidate = number(c["candidate_price"])
    price = number(result["predicted_price"])
    require(
        c["primary"] in ("reference", "candidate")
        and abs(price - (ref if c["primary"] == "reference" else candidate)) <= 0.5
        and 0 <= info["lower"] < ref < info["upper"]
        and c["independent_reference"] == (ref if blind is None else blind),
        "Inconsistent reference",
    )
    return {
        "price": price,
        "reference": ref,
        "candidate": candidate,
        "lower": info["lower"],
        "upper": info["upper"],
        "confidence": info["confidence"],
        "primary": c["primary"],
        "asOf": info["as_of"],
        "referenceAsOf": c["reference_as_of"],
    }


def capture(
    db: sqlite3.Connection, api: LocalAPI, home: Record, version: Record, snapshot_sha: str
) -> None:
    key = subject(home["url"])
    inputs = home["input"]
    identity = building(home["name"], inputs["living_area"], inputs["rooms"])
    ask = None if inputs.get("listing_price") in ("", None) else number(inputs["listing_price"])
    require(ask is None or home["stage"] != "Bidding", "Cannot score a bid as an ask")
    data: Record = {
        "inputs": inputs,
        "profile": home["profile"],
        "stage": home["stage"],
        "release": version,
        "ask": ask,
    }
    revision = digest(data)
    last = db.execute(
        "SELECT building,revision FROM forecasts WHERE subject=? ORDER BY seq DESC LIMIT 1", (key,)
    ).fetchone()
    if last:
        require(last[0] == identity, "Property identity changed under the same ID")
        if last[1] == revision:
            return
    if db.execute("SELECT 1 FROM sales WHERE subject=?", (key,)).fetchone():
        return
    first_seen = now().isoformat()
    # The URL disambiguates the request. The stored revision already belongs
    # to this subject, so the transport change must not create a new forecast.
    request = {**inputs, "listing_url": home["url"]}
    independent = predict(api, version, request, None)
    listed = None if ask is None else predict(api, version, request, ask, independent["reference"])
    data.update(
        firstSeen=first_seen,
        snapshotDate=home["date"],
        snapshotSha256=snapshot_sha,
        independent=independent,
        listed=listed,
    )
    db.execute(
        "INSERT INTO forecasts(subject,building,revision,observed_at,document) VALUES(?,?,?,?,?)",
        (key, identity, revision, now().isoformat(), encode(data)),
    )


def verify_snapshot(homes: dict[str, Record], raw: bytes) -> str:
    # The source also contains project cards. Require exact agreement on
    # every individual apartment before attaching a file fingerprint.
    rows = json.loads(raw)["listings"]
    items = {
        item["url"]: item
        for item in rows
        if item.get("type") == "Lägenhet"
        and item.get("city") == "Stockholm"
        and item.get("kind") in ("annons", "bostad")
        and item.get("address")
        and item.get("neighborhood")
        and item.get("areaMinM2")
        and item["areaMinM2"] == item.get("areaMaxM2")
        and item.get("roomsMin")
        and item["roomsMin"] == item.get("roomsMax")
    }
    require(
        items.keys() == {home["url"] for home in homes.values()}, "Snapshot membership mismatch"
    )
    for key, home in homes.items():
        row = items[home["url"]]
        inputs = home["input"]
        expected = None
        if (
            row.get("status") != "Budgivning pågår"
            and row.get("priceMinSek")
            and row["priceMinSek"] == row["priceMaxSek"]
        ):
            expected = number(row["priceMinSek"])
        ask = inputs.get("listing_price")
        require(
            f"{row['kind']}/{row['id']}" == key
            and building(row["address"], row["areaMinM2"], row["roomsMin"])
            == building(home["name"], inputs["living_area"], inputs["rooms"])
            and (number(ask) if ask else None) == expected,
            "Catalogue does not match local snapshot",
        )
    return hashlib.sha256(raw).hexdigest()


def import_sales(db: sqlite3.Connection, incoming: Path) -> None:
    for source in sorted(incoming.glob("*.json")):
        require(not source.is_symlink() and source.is_file(), "Invalid sales file")
        rows = json.loads(source.read_text())
        require(isinstance(rows, list), "Expected an array of confirmed sales")
        for sale in rows:
            require(
                sale["price_type"] == "Slutpris"
                and type(sale["sold_price"]) is int
                and sale["sold_price"] > 0,
                "Confirmed sale prices only",
            )
            key = subject(sale["listing_url"])
            tx = sale["sale_id"]
            require(isinstance(tx, str) and tx.strip() == tx and tx, "Invalid transaction ID")
            identity = building(sale["address"], sale["living_area"], sale["rooms"])
            data = encode(
                {
                    "key": key,
                    "tx": tx,
                    "identity": identity,
                    "sold": day(sale["sold_date"]).isoformat(),
                    "price": sale["sold_price"],
                }
            )
            db.execute(
                "INSERT OR IGNORE INTO sales VALUES(?,?,?,?)", (key, tx, now().isoformat(), data)
            )


def stats(points: list[tuple[Record, int]]) -> Record:
    def error(kind: str) -> int | None:
        return round(mean(abs(p[kind] - price) for p, price in points)) if points else None

    return {
        "n": len(points),
        "mae": error("price"),
        "referenceMae": error("reference"),
        "candidateMae": error("candidate"),
        "high": sum(p["price"] - price > 500000 for p, price in points),
    }


def project(db: sqlite3.Connection, homes: dict[str, Record]) -> tuple[Record, Record]:
    outcomes: dict[str, list[Record]] = {}
    for raw, count in db.execute(
        "SELECT outcome,count(*) OVER(PARTITION BY transaction_id) FROM sales"
    ):
        outcome = json.loads(raw)
        outcomes.setdefault(outcome["key"], []).append(dict(outcome, duplicates=count))
    history: dict[str, list[Record]] = {}
    for key, building_id, ts, doc in db.execute(
        "SELECT subject,building,observed_at,document FROM forecasts ORDER BY seq"
    ):
        history.setdefault(key, []).append(
            dict(json.loads(doc), building=building_id, observedAt=ts)
        )
    # Keep the existing projection readable by older clients for unambiguous
    # catalogues. Otherwise use full URLs for every entry, including after settlement.
    use_urls = len({home["input"]["listing_id"] for home in homes.values()}) != len(homes)
    view: Record = {}
    samples: dict[str, list[tuple[Record, int]]] = {
        k: []
        for k in ("independent", "listed", "profile_independent", "profile_listed", "gap", "other")
    }
    excluded = 0
    for key, revisions in history.items():
        first, last = revisions[0], revisions[-1]
        priced = next((x for x in revisions if x["ask"] is not None), None)
        if key in outcomes:
            sales = outcomes[key]
            sale = sales[0]
            if len(sales) != 1 or sale["duplicates"] != 1 or sale["identity"] != first["building"]:
                excluded += 1
                continue
            for route, record in (("independent", first), ("listed", priced)):
                if not record:
                    continue
                observed = datetime.fromisoformat(record["observedAt"]).astimezone(STOCKHOLM).date()
                if observed >= date.fromisoformat(sale["sold"]):
                    if route == "independent":
                        excluded += 1
                    continue
                point = record[route], sale["price"]
                samples[route].append(point)
                if record["profile"]:
                    samples["profile_" + route].append(point)
                    if route == "listed":
                        # Use both points observed together on the first *priced* day.
                        gap = record["independent"]["price"] - record["listed"]["price"]
                        samples["gap" if gap >= 500_000 else "other"].append(point)
            continue
        if key in homes:
            home = homes[key]
            projection_key = home["url"] if use_urls else home["input"]["listing_id"]
            view[projection_key] = {
                "firstSeen": first["firstSeen"],
                "observedAt": last["observedAt"],
                "revisions": len(revisions),
                "ask": last["ask"],
                "firstAsk": priced["ask"] if priced else None,
                "independent": last["independent"],
                "listed": last["listed"],
            }
    settled = len(samples["independent"])
    summary = {
        "tracked": len(history),
        "profileGap": stats(samples["gap"]),
        "profileOther": stats(samples["other"]),
        "active": len(view),
        "priced": sum(x["ask"] is not None for x in view.values()),
        "settled": settled,
        "pending": len(history) - settled - excluded,
        "excluded": excluded,
        "unmatched": len(outcomes.keys() - history.keys()),
        "independent": stats(samples["independent"]),
        "listed": stats(samples["listed"]),
        "profile": {
            "independent": stats(samples["profile_independent"]),
            "listed": stats(samples["profile_listed"]),
        },
    }
    return view, summary


def scan(root: Path, api: LocalAPI, snapshot: Path) -> Record:
    """Single-writer run. A failure leaves the prior projection untouched."""
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    incoming = root / "incoming"
    incoming.mkdir(mode=0o700, exist_ok=True)
    with closing(sqlite3.connect(root / "tracker.sqlite3")) as db:
        db.executescript(SCHEMA)
        db.execute("BEGIN IMMEDIATE")
        version = release(api)
        stamp, homes = catalogue(api)
        sha = verify_snapshot(homes, snapshot.read_bytes())
        import_sales(db, incoming)
        for home in homes.values():
            capture(db, api, home, version, sha)
        require(
            release(api) == version
            and catalogue(api) == (stamp, homes)
            and sha == hashlib.sha256(snapshot.read_bytes()).hexdigest(),
            "Snapshot changed mid-scan",
        )
        view, summary = project(db, homes)
        result = {
            "version": 1,
            "capturedAt": now().isoformat(),
            "snapshotDate": stamp,
            "snapshotSha256": sha,
            "recipe": version["recipe"],
            "components": version["components"],
            "summary": summary,
            "listings": view,
        }
        with tempfile.NamedTemporaryFile(mode="w", dir=root, delete=False) as f:
            f.write(encode(result))
        db.commit()
        Path(f.name).replace(root / "current.json")
        return result
