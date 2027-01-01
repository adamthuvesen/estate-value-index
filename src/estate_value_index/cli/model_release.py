"""``evi check-model`` and ``evi promote-model``: the quality gate and the production copy."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from pydantic import BaseModel, Field, ValidationError

from estate_value_index.model_artifacts import (
    DEFAULT_MODEL_PREFIX,
    LISTING_MODEL_ID,
    PRODUCTION_MODEL_IDS,
    DataFingerprint,
    installed_package_version,
    production_artifact_names,
    required_production_artifact_files,
)
from estate_value_index.utils.gcs import promote_model_artifacts
from estate_value_index.utils.settings import get_settings


class ReleaseMetrics(BaseModel):
    model_id: str
    requires_listing_price: bool = Field(strict=True)
    package_version: str
    commit_sha: str = Field(min_length=1)
    data_fingerprint: DataFingerprint
    median_ape: float = Field(strict=True, ge=0, allow_inf_nan=False)


def check_main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="evi check-model",
        description="Check both models against the same training snapshot and MdAPE limit.",
    )
    parser.add_argument("--model-dir", type=Path, default=Path("web/models"))
    parser.add_argument("--model-prefix", default=DEFAULT_MODEL_PREFIX)
    parser.add_argument(
        "--max-median-ape",
        type=float,
        default=None,
        help="Default: MAX_MEDIAN_APE_THRESHOLD from the settings.",
    )
    args = parser.parse_args(argv)

    threshold = (
        get_settings().max_median_ape_threshold
        if args.max_median_ape is None
        else args.max_median_ape
    )
    if not 0 < threshold < 1:
        print("MdAPE limit must be a fraction between 0 and 1", file=sys.stderr)
        return 1
    first = None
    for route in PRODUCTION_MODEL_IDS:
        path = args.model_dir / production_artifact_names(route, args.model_prefix).metrics
        try:
            metrics = ReleaseMetrics.model_validate_json(path.read_bytes())
            if metrics.model_id != route or metrics.requires_listing_price != (
                route == LISTING_MODEL_ID
            ):
                raise ValueError("wrong model or asking-price policy")
            if metrics.package_version != installed_package_version():
                raise ValueError("package version mismatch")
            if first and (
                metrics.commit_sha != first.commit_sha
                or metrics.data_fingerprint != first.data_fingerprint
            ):
                raise ValueError("models come from different commits or training snapshots")
            if metrics.median_ape > threshold:
                raise ValueError(f"MdAPE {metrics.median_ape:.2%} exceeds {threshold:.2%}")
        except (OSError, ValueError) as exc:
            detail = "invalid metrics" if isinstance(exc, ValidationError) else str(exc)
            print(f"Quality gate failed for {route}: {detail}", file=sys.stderr)
            return 1
        first = metrics
        print(f"{route} MdAPE {metrics.median_ape:.2%} <= {threshold:.2%}")
    return 0


def promote_main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="evi promote-model",
        description="Copy validated Vertex artifacts to gs://<bucket>/models/, which serving reads.",
    )
    parser.add_argument("--model-uri", required=True, help="gs:// URI the Vertex trainer wrote to.")
    parser.add_argument("--model-prefix", default=DEFAULT_MODEL_PREFIX)
    parser.add_argument("--approved", action="store_true", help="Allow the production GCS write.")
    args = parser.parse_args(argv)

    promoted = promote_model_artifacts(
        args.model_uri,
        required_production_artifact_files(args.model_prefix),
        approved=args.approved,
    )
    print(json.dumps({"promoted": promoted}, indent=2))
    return 0
