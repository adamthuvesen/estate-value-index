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

    old = SOURCES / "through-20260706.jsonl"
    new = SOURCES / "h2-20261230.json"
    with old.open() as source:
        original = eligible_sales(
            pd.DataFrame.from_records((json.loads(line) for line in source), columns=FIELDS),
            pd.Timestamp("2026-09-01"),
        )
    if original.sold_date.max() > pd.Timestamp("2026-07-06"):
        raise ValueError("Expected the July 6 baseline archive")
    fresh, candidates = merge(original, json.loads(new.read_bytes()))
    if not fresh.sold_date.between("2026-07-01", "2026-12-31").all():
        raise ValueError("Expected H2 2026 sales")
    # Keep unmatched addresses as evaluation cases. eligible_sales removes them for fits.
    combined = (
        pd.concat(
            [
                original.assign(source_batch="archive"),
                fresh.loc[fresh["add"], FIELDS].assign(source_batch="h2"),
            ],
            ignore_index=True,
        )
        .sort_values(["sold_date", "listing_id"])
        .reset_index(drop=True)
    )
    pd.testing.assert_frame_equal(
        combined.loc[combined.latitude.notna(), FIELDS].reset_index(drop=True), candidates
    )
    print(install(combined, ROOT, {old.name: digest(old), new.name: digest(new)}))


if __name__ == "__main__":
    main()
