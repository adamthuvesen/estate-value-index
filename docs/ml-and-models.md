# ML and models

Training fits two LightGBM models. [ADR 0005](adr/0005-shared-valuation.md)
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

Both routes start from the same raw independent estimate. Training replays
each month in order to build earlier predictions. The physical estimator
has no access to asking prices or their availability. Missing coordinates
fall back to an area or overall search center for comparables. In this case
the precise location stays unknown and the layout correction is skipped.

- `no_list_price_v3` uses 68 numeric inputs including size, rooms, fee,
  floor, construction year, amenities, location, H3 support, local sales
  and market trends. Estimate a market-adjusted comparable value and fit
  the ratio of sale price to that value. Reduce the influence of uncertain
  fee imputations using earlier errors. At prediction time average a known
  fee with a supported local estimate. Apply market, neighborhood and
  layout corrections to the raw estimate for this route only.
- `with_list_price_v3` fits the log sale-to-ask ratio on 53 numeric inputs.
  Compare each recorded ask with the raw physical forecast for that month.
  Historical asking-price patterns and price endings inform a separate
  calibration fitted on earlier bid errors. The model uses the original
  listing attributes for this step.

For months with fewer than 3,000 mature physical training rows the historical
comparison uses the unadjusted comparable estimate. After 18 months, forward
bid predictions and local residuals begin to accumulate. Layout calibration
starts after 24 months. Sparse histories can skip corrections. Training
therefore fits temporary historical models in addition to the two retained
estimators. The API needs no training files, private scripts or extra services.
The web form preserves municipality, room count and coordinates. For monthly
artifacts the API passes only supplied attributes, including explicit values
equal to schema defaults. Older tiered artifacts retain the original server defaults.

The two model IDs and artifact filenames are unchanged. Automatic routing
uses `with_list_price` only with a positive listing price. The stored training
fingerprint covers eligible history, including warmup. `production_n_train`
counts fitted examples after route selection. `features_used` preserves model order.

By default, holdout evaluation freezes one model and snapshot at the month containing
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
- Validate an existing model pair offline with `RUN_MODEL_REGRESSION=1 EVI_TEST_MODEL_DIR=/path/to/models uv run --no-sync pytest -q --no-cov tests/test_model_regression.py`. This checks saved metrics and artifact integrity. Measuring a new cohort needs a separate replay.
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
Explicit older feature-set names are rejected. Regenerate v2 artifacts with the current trainer before using this code. Keep prior versions with their matching code for rollback.

Keep joblib artifacts private. They contain location and transaction-derived
facts for comparable searches. The context JSON contains only snapshot dates
and support counts. Inspect the sales cutoff and market month before use.

## Local sales workflow

Run `just eval-local` for the monthly replay, then `just train-local` for local model fits.
The replay writes aggregate metrics to `docs/internal/evaluation.json`. Both routes use the same private
`../estate-value-index-data/sales/current/training.json` snapshot. The command
disables GCS, keeps the normal monthly cutoff, and writes under
`docs/internal/local-models`. The unqualified cloud training command has
different defaults. Do not mix active listings or earlier exports into this file.

The snapshot is prepared once from the audited sources. On the machine with
the private source files and checksum list, `just rebuild-local-sales` verifies
the inputs, runs the merge and advances the current pointer after validation.
For a new period, audit identity, filters, coverage and event dates before
updating the source list and merge rules. Keep previous versions for rollback.
The local commands split exclusively by sale date. Evaluation scores every
sale in the latest six calendar months, including the newest partial month.
Each monthly fit uses sales strictly before the first minus 30 days.
Training applies the same lag to the current Stockholm month. Its
`--holdout-months 6` reserves the latest six eligible months for a single
calibration holdout before refitting on all eligible sales. Use the rolling
replay for accuracy reporting. Sales without reliable coordinates participate
only in evaluation. Source file names and checksums stay in the manifest.
