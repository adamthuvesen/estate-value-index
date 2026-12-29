# ML and models

Training fits one LightGBM per route. [ADR 0004](adr/0004-monthly-valuations.md)
describes the decision and the [glossary](../GLOSSARY.md) defines the terms.

Private model scoreboards, exact holdout slices, local backfill notes, and
feature-selection research belong under `docs/internal/`. That directory is
intentionally git-ignored.

## Where to work

- Production training entrypoint: `uv run python -m estate_value_index.cli train-production-models`
- Shared training data and metrics: `src/estate_value_index/ml/training_workflow/`
- Feature engineering: `src/estate_value_index/ml/features/`
- Data loading and preprocessing: `src/estate_value_index/ml/data_loader.py`, `src/estate_value_index/ml/preprocessing.py`
- Model serving: `api_server.py`
- Snapshot and route selection live in `ml/features/comparables.py` and `ml/monthly.py`.

## Training contract

Use an authorized Stockholm apartment extract. Where present, `property_type`
must identify an apartment (Lägenhet or Apartment). A file without that column
is assumed to be apartment-only. Require positive sale price and size, a sale
date and coordinates in the regional sanity bounds. Retain the full price range.
Sort equal dates by listing ID. Collapse repeated events by date, normalized
municipality and address, and sale price. Different units can share that key.
Address never enters a feature or a snapshot.

For each month, the training examples and subsequent predictions use the same
snapshot builder. History ends **strictly before the first day minus 30 days**.
Use the last complete market month before that cutoff from the packaged sales
CSV. The first six months only supply history. A sale month is a retrospective
proxy for the prediction month. Recorded asks can include revisions. The
backtest cannot establish launch-day accuracy.

The model uses size, rooms, fee, floor, building age, elevator, balcony,
coordinates, season, municipality, area normalized by `normalize_area_for_model`,
H3 cells at resolutions 9 and 10, local price and support summaries, and the
market index, volume and trend. The nearest 128 prior candidates are selected by
distance and size and weighted by distance, size and recency. When coordinates
are absent the search starts at the area median or overall median. The H3 cells
and nearest distance remain missing. Unknown categories remain missing.
The web form preserves municipality, exact room counts and decimal coordinates
when importing a listing. Missing municipality, area and rooms stay blank.
For monthly artifacts the API passes only supplied attributes to the snapshot.
Explicit values are preserved even when equal to a schema default. Older
artifacts retain the original server defaults and capture timestamp.

- `no_list_price_v2` uses 49 inputs and predicts log1p of market-normalized
  price. At inference it reverses the transformation at the snapshot index.
  It cannot access the ask, its availability, or past ask premiums.
- `with_list_price_v2` uses positive recorded asks for fitting. It adds ask,
  ask per square meter, ask relative to local comparables, prior local
  sale-to-ask ratio, adjusted ask and rounding. It predicts log sale-to-ask
  ratio with fair loss and converts back to SEK.

The two model IDs and artifact filenames are unchanged. Automatic routing
uses `with_list_price` only with a positive listing price. The stored training
fingerprint covers eligible history, including warmup. `production_n_train`
counts fitted examples after route selection. `features_used` preserves model order.

Holdout evaluation freezes one model and snapshot at the month containing
the 80% split of post-warmup rows. Both routes use that month and exclude
the preceding 30 days. Estimate range factors come from this holdout.
New fits give predicted prices below 3 million SEK a separate bucket.
Sparse buckets use pooled factors. Older artifacts keep their original edges.
The empirical 35th and 65th percentiles define a central 30% interval before
the web app rounds its endpoints outward to 100,000 SEK. The wider displayed
range has different coverage.
Fit the saved models again on all eligible training rows. Scores from
revaluing earlier sales with that final model are in-sample, including any
self-matches. Never use them for accuracy reporting.

## Model artifacts

- `web/models/` is generated output, ignored by git, and should not be
  hand-edited.
- Runtime model sync can come from GCS through `scripts/startup.sh`.
- Model integrity uses `.sha256` sidecars; do not bypass those checks casually.
- Training writes `package_version`, `commit_sha`, and `data_fingerprint` into each `*_metrics.json`. The API refuses a model with a missing or different `package_version`, so retrain after a version bump and before the next deploy. See [ADR 0003](adr/0003-stamp-and-fingerprint-model-artifacts.md).
- Features have one code path, `ml/features/`, for training and serving. Materialized features and drift monitoring were deleted: [ADR 0002](adr/0002-no-materialized-features-or-drift-monitoring.md).

## Checks to run

- General ML changes: `uv run pytest tests/ml tests/test_training.py tests/test_features.py`
- Leakage-sensitive changes: `uv run pytest tests/ml/test_temporal_leakage.py`
- Model serving/integrity: `uv run pytest tests/api/test_model_integrity.py tests/test_api_server.py`
- Real train and serve on synthetic data: `just verify train serve`

## Reproducible monthly refit

Run locally with a private input and output directory. Set `MONTH_START` to
a date in `YYYY-MM-01` form. Omitting `--as-of` takes the current Stockholm
month. These instructions do not schedule a job.

```bash
GCS_ENABLED=false uv run evi train-production-models --data-source json \
  --data-file "$APARTMENT_EXPORT" --model-dir "$PRIVATE_MODEL_DIR" --as-of "$MONTH_START"
```

The optional `--tune` evaluates five parameter sets on an inner chronological
split and reuses the winner for holdout and final fitting. Fixed parameters
are the default. The former ensemble flag `--n-splits` is accepted and ignored.
Explicit v1 feature-set names are rejected.

Keep joblib artifacts private. They contain location and transaction-derived
facts for comparable searches. The context JSON contains only snapshot dates
and support counts. Inspect the sales cutoff and market month before use.
