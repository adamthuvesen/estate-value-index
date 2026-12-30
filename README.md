# Estate Value Index

[![License](https://img.shields.io/github/license/adamthuvesen/estate-value-index)](LICENSE) ![Python](https://img.shields.io/badge/python-3.14%2B-blue)

Estate Value Index estimates sale prices for Swedish homes. The Stockholm
web app lets you see how an asking price changes the estimate and compare
recent sales with the model’s predictions.

The pipeline takes authorized listings from BigQuery through LightGBM
training to a FastAPI service and a Next.js app.

## Quickstart

Try the app on 400 synthetic listings with [uv](https://docs.astral.sh/uv/)
and Node.js 24. uv can install Python 3.14. No cloud credentials are required.

```bash
git clone https://github.com/adamthuvesen/estate-value-index
cd estate-value-index
uv sync --all-extras
npm ci --prefix web
```

[Run the synthetic demo](docs/api-web-deploy.md#synthetic-web-demo) to train
both models and start the servers. Then try two comparisons.

- **[Value Finder](http://localhost:3000/value-finder)** — Filter by area to see which homes sold above or below the estimate.
- **[Predictor](http://localhost:3000)** — Enter a fictional home’s details, then add an asking price and compare the estimates.

## From listings to estimates

[GitHub Actions](.github/workflows/ml-pipeline.yml) runs the same
[`evi` commands](src/estate_value_index/cli/) you can use locally.

1. **Ingest sales.** The signed Booli API and authorized exports share a
   [listing schema](schemas/bq_raw_listings.json). One invalid row stops the BigQuery load.
2. **Find comparable homes.** Features include floor area, room density and
   prices per square meter for similar-sized homes and nearby H3 grid cells.
   Each month uses sales strictly before its first day minus 30 days.
3. **Train two LightGBM models.** Estimate value from property features
   and nearby sales. Compare a positive asking price with that estimate
   to predict the final sale price.
4. **Serve estimates.** FastAPI’s `POST /predict` selects the asking-price
   model when `listing_price` is positive. Otherwise it returns the independent
   estimate with market, neighborhood and layout adjustments.

## Deployment and safeguards

Training runs locally or on Vertex AI, with optional Optuna tuning.
The [deploy workflow](.github/workflows/deploy.yml) packages FastAPI and
Next.js in one Cloud Run container.

- **Evaluation.** Splitting by `sold_date` keeps future sales out of training.
  Vertex AI models must pass a median absolute percentage error check before
  promotion to Google Cloud Storage.
- **Model integrity.** Startup downloads models separately from the image.
  FastAPI checks SHA-256 checksums and package versions. `/health` reports
  training commits and data fingerprints.
- **Access.** Cloud Run uses internal ingress and can read the artifact bucket
  without BigQuery access. Cloud writes and Vertex AI jobs require approval.
- **Data rights.** Use authorized sources and respect their terms and access
  controls. Only synthetic listings are included. Real records, geocodes,
  trained models and production metrics stay private.

## Documentation

- [Architecture](docs/architecture.md) maps the CLI commands, modules and design decisions.
- [Data pipeline](docs/data-pipeline.md) covers authorized inputs, configuration and BigQuery loads.
- [ML and models](docs/ml-and-models.md) explains the feature sets, temporal evaluation and monthly snapshots.
- [API, web and deployment](docs/api-web-deploy.md) walks through local servers, Value Finder and Cloud Run.
