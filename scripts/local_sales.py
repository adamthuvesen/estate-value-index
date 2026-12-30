"""Install a versioned, address-free local training snapshot from the audited merge."""

import hashlib
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory

import pandas as pd

from estate_value_index.ml.monthly import eligible_sales

ROOT = Path("../estate-value-index-data/sales")
SOURCES = ROOT.parent / "sources"
CURRENT = ROOT / "current"


def current_file() -> Path:
    snapshot = CURRENT.resolve(strict=True)
    metadata = json.loads((snapshot / "manifest.json").read_bytes())
    path = snapshot / "training.json"
    if digest(path) != metadata["sha256"]:
        raise ValueError("Current sales checksum mismatch")
    return path


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def install(sales: pd.DataFrame, root: Path, sources: dict[str, str]) -> Path:
    # Identity was resolved during the merge. A second address pass would collapse
    # separate units with identical prices. Keep listing IDs and dates for validation.
    table = sales.drop(columns="address")
    last = table.sold_date.max()
    check_origin = last.replace(day=1) + pd.DateOffset(months=3)
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    with TemporaryDirectory(dir=root) as tmp:
        stage = Path(tmp) / "snapshot"
        stage.mkdir(mode=0o700)
        path = stage / "training.json"
        table.to_json(path, orient="records", date_format="iso", double_precision=15)
        loaded = eligible_sales(pd.DataFrame(json.loads(path.read_bytes())), check_origin)
        pd.testing.assert_frame_equal(
            loaded.fillna(pd.NA),
            table.loc[table.latitude.notna()].reset_index(drop=True).fillna(pd.NA),
            check_dtype=False,
            rtol=1e-14,
            atol=1e-14,
        )
        checksum = digest(path)
        manifest = {
            "rows": len(table),
            "training_candidates": len(loaded),
            "first": str(table.sold_date.min().date()),
            "last": str(last.date()),
            "sha256": checksum,
            "sources": sources,
        }
        (stage / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
        target = root / f"{last.date()}-{checksum[:12]}"
        if target.exists():
            if any(digest(target / p.name) != digest(p) for p in stage.iterdir()):
                raise ValueError("Existing snapshot does not match the rebuild")
        else:
            stage.rename(target)
        current = root / "current"
        if current.exists() and not current.is_symlink():
            raise ValueError("Refusing to overwrite an unmanaged current path")
        link = Path(tmp) / "current"
        link.symlink_to(target.name)
        link.replace(current)
        return current / "training.json"


def main() -> None:
    os.umask(0o077)
    from scripts.sold_replay import FIELDS, merge

    # The checksum list identifies input files. Export dates never define cohorts.
    inputs = [
        Path(line.split(maxsplit=1)[1])
        for line in (SOURCES / "inputs.sha256").read_text().splitlines()
        if line.strip()
    ]
    archives = [p for p in inputs if p.suffix == ".jsonl"]
    exports = [p for p in inputs if p.suffix == ".json"]
    if len(archives) != 1 or len(exports) + 1 != len(inputs):
        raise ValueError("Expected one JSONL archive and zero or more sold JSON exports")
    with archives[0].open() as source:
        raw = pd.DataFrame.from_records((json.loads(line) for line in source), columns=FIELDS)
    latest = pd.to_datetime(raw.sold_date, errors="coerce").max()
    # Normalize the entire archive. The actual lag is applied at each fitting origin.
    combined = eligible_sales(raw, latest.replace(day=1) + pd.DateOffset(months=3))
    for path in exports:
        fresh, _ = merge(combined, json.loads(path.read_bytes()))
        combined = (
            pd.concat([combined, fresh.loc[fresh["add"], FIELDS]], ignore_index=True)
            .sort_values(["sold_date", "listing_id"])
            .reset_index(drop=True)
        )
    print(install(combined, ROOT, {path.name: digest(path) for path in inputs}))


if __name__ == "__main__":
    main()
