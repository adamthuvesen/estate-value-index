# API, web, and deploy

The app serves predictions through FastAPI and a Next.js frontend/API layer in one deployable container.

## Synthetic web demo

After [installing the dependencies](../README.md#quickstart), run this block
in Bash from the repository root. Use a fresh clone to avoid overwriting
existing models in `web/models/` and statistics in `data/derived/`.

```bash
export GCS_ENABLED=false
export FOLIO_SYNTHETIC=true
export WEB_DATA_FILE=data/raw/booli/synthetic.jsonl
uv run python - > "$WEB_DATA_FILE" <<'PY'
import json
import sys
sys.path.insert(0, ".agents/skills/verify-estate-value-index")
from fixtures import synthetic_listings

for row in synthetic_listings():
    print(json.dumps(row, ensure_ascii=False))
PY
uv run evi train-production-models \
  --data-source json --data-file "$WEB_DATA_FILE" --n-splits 2
./scripts/dev_web.sh --refresh-data
```

The generator creates 400 synthetic listings. The script compares sales
against estimates made without the asking price, then builds area and
citywide statistics.

Open the [detailed Value Finder](http://localhost:3000/reference/value-finder) to compare sold prices with scored values.
Open [Estate Value Index](http://localhost:3000) and choose **Change home → Enter manually**
to score a home. Without a configured listing snapshot, the opening examples are fictional. Independent valuations omit
the asking price. A positive asking price enables a second, listing-aware valuation.
Bands describe historical errors and have no guaranteed coverage.

EVI requests up to 12 recent sales from the local analysis dataset via
`POST /api/comparables`. It matches property type and living area within 20%.
With coordinates, the map shows relative locations within 500 m. With no
coordinate matches, EVI uses area and municipality and omits the map.
Sales and test bids never change the estimate. Bids, the selected home, saved reports and appearance stay in React state across
EVI pages. A full page reload or closing the tab ends the session.

The simulator starts at the exact ask when supplied. Without an ask it can
start from a size-adjusted median or the independent range. The slider uses
25,000 kr steps. Manual entries accept whole kronor inside its bounds.
The financing comparison uses illustrative down payment, annual interest
and annual repayment percentages. First-month outflow includes the fee
and one twelfth of each annual charge on the opening loan. It excludes tax
effects, utilities and insurance. A missing fee yields a subtotal and excludes
that home from total comparisons. Adjusting these assumptions affects only
the session comparison and the bid ceiling display.

[Market](http://localhost:3000/stats), [Areas](http://localhost:3000/areas)
and [Sales](http://localhost:3000/value-finder) use the same sale history as
comparables. They default to the last 12 calendar months ending with the
latest recorded sale. The default profile selects inner Stockholm apartments
of 50–75 m² with two or more rooms and a known floor above zero. The inner
area filter follows the six districts in `scripts/score_sold.py`. The 6–9 M kr
option additionally filters on realised sale price. The market chart leaves
gaps when monthly price samples contain fewer than three sales. Sale register
entries omit addresses, listing IDs and coordinates.

Save a home with the bookmark, open an area report, then select a sale to test
its price per m² against the current home. Compare saved bids in the
[shortlist](http://localhost:3000/shortlist). The earlier detailed pages are
available under `/reference` on the standard build.

The [predictor](http://localhost:3000/predictor) and [FastAPI docs](http://localhost:8000/docs)
use the same local models. Enter details manually to stay on synthetic data.

Press Ctrl-C to stop both servers. To restart with the saved models and data,
run these commands from the repository root.

```bash
export GCS_ENABLED=false
export FOLIO_SYNTHETIC=true
export WEB_DATA_FILE=data/raw/booli/synthetic.jsonl
./scripts/dev_web.sh --skip-data
```

The screenshot below illustrates the filters and sale cards with a populated
dataset. The synthetic demo will show different properties and totals.

![Value Finder filters and sale cards showing the gap between each sale price and the estimate](assets/value-finder.png)

## Verify the pipeline

After installing the Python and web dependencies, run `just verify all` with
[just](https://just.systems/) from the repository root. This optional check
uses the same fixture generator as the web demo and deletes its temporary
models when it finishes.

Look for four `PASS` lines and an evidence directory under `.verify/runs/`.
The verifier runs the real CLI and FastAPI app in a temporary copy.

- **Training** fits both models and checks the saved files against their
  checksums and the number of input rows.
- **Serving** requests a prediction in SEK, checks the estimate range factors
  and tests how the API handles invalid requests and incompatible models.
- **Analytics** generates the sales comparisons, area statistics and citywide
  summary, then checks the web app's types against the Python schemas.
- **Approval checks** confirm that operations such as a BigQuery load or a
  Vertex AI job stop without explicit approval.

The verifier allows 40 seconds per command and 60 seconds for the full run.
On slower machines, training can time out before the serving and analytics
checks run. The [quickstart](../README.md#quickstart) runs training directly
without those limits. See the [contributor guide](../AGENTS.md) for other checks.

## Local development with your own data

Follow the [data access and configuration guide](data-pipeline.md#environment)
and supply a local listings file as well as a trained model. Even with
`--skip-data`, the startup script checks for both. The default file is
`data/raw/booli/booli_listings_prod.json`. Set `WEB_DATA_FILE` to change it.

```bash
./scripts/dev_web.sh                 # generate any missing datasets
./scripts/dev_web.sh --refresh-data  # rebuild after data or model changes
./scripts/dev_web.sh --skip-data     # reuse existing JSON
```

To run the processes separately, use `uv run uvicorn api_server:app --port 8000`
and, in a second terminal, `cd web && npm run dev`. If you change the API port,
set `PREDICTION_API_URL` for Next.js. The combined script accepts `API_PORT`
and sets that URL for you. Set `PORT` and `WEB_PORT` together to change the
Next.js port and the URL the script prints.

## Where to work

- FastAPI prediction service: `api_server.py`
- Next.js pages and API routes: `web/src/app/`, `web/src/app/api/`
- Shared web parsing and URL utilities: `web/src/lib/`
- Container startup: `Dockerfile`, `scripts/startup.sh`
- Cloud Run deploy: `.github/workflows/deploy.yml` (the only deploy path)

## API and web rules

- API routes that need Node APIs should export `runtime = 'nodejs'`.
- Browser storage is banned in web code by the oxlint config (`web/.oxlintrc.json`).
- Booli URL handling should stay allow-listed and timeout-bound.
- Keep FastAPI errors from leaking stack traces; responses should expose correlation IDs where applicable.
- Prediction work should not block the event loop when existing code already offloads it.
- Next.js routes that read enrichment files should return opaque 500s and log details server-side.

## Deploy/runtime notes

- The container runs Next.js and FastAPI together.
- The Cloud Run service uses internal ingress and runs under a dedicated least-privilege runtime service account (`evi-cloud-run-runtime@...`, created by `scripts/setup_gcp.sh`). It does not use the default compute SA. The runtime service account has bucket-scoped GCS object-read and nothing else: no BigQuery and no project Editor. The request path only reads model/enrichment artifacts. Deploy paths attach the service account via `--service-account` and refuse to deploy if it is missing, so the service can't silently fall back to the broad default identity.
- Post-deploy validation adapts to ingress. With internal ingress (the default here), it checks Cloud Run revision readiness via `gcloud run services describe` instead of probing the service URL. An external probe of an internal-ingress service only hits a Google Frontend 404.
- Models are not committed or baked into the image; `scripts/startup.sh` can sync required artifacts from your configured GCS bucket.
- `GCS_ENABLED` often differs between dev, CI, and production.
- `scripts/startup.sh` refuses to start if required model downloads fail or `.joblib.sha256` sidecars are missing.
- Deployment scripts use `set -euo pipefail`; keep destructive or cloud-mutating scripts explicit about required variables and dry-run behavior.

## Checks to run

- FastAPI/API changes: `uv run pytest tests/test_api_server.py tests/api`
- Web route changes: `cd web && npm test`
- Deploy/startup changes: `uv run pytest tests/test_deployment_integration.py tests/api/test_gcs_sidecar_upload.py`
- Full confidence before commit: `just check`. Prove a user-facing change with `just verify` (the `verify-estate-value-index` skill).
- Web toolchain: Node 24 (`web/.nvmrc`), `npm ci --prefix web`, oxlint and oxfmt.

## Local listing snapshot

This optional mode is for an isolated, loopback-only server with local sales and
a compatible local predictor. Keep private files outside the web tree. Bind
the server to `127.0.0.1`, set `GCS_ENABLED=false`, use the loopback prediction
API in `PREDICTION_API_URL` and set `FOLIO_LOCAL_ORIGIN` to the exact web origin
(`http://127.0.0.1` with its port). Leave these settings out of deployed builds.

Use server-only variables `FOLIO_LISTINGS_FILE`, `FOLIO_LISTINGS_SHA256` and
`FOLIO_LISTINGS_DATE` (YYYY-MM-DD) for an authorized local Booli search export
with a count and a listings array. To enable approximate building matches, set
`FOLIO_GEO_FILE` and `FOLIO_GEO_SHA256` to the historical JSONL archive and
its verified digest. Only pre-June 2026 Stockholm sales at a matching address
with tightly clustered coordinates contribute. A missing match leaves the
coordinates blank. Restart after selecting a different verified snapshot.

The opening report selects a matching apartment when available. `/listings`
searches the snapshot and scores the visible page with the independent
model. Edit the search summary to set listing criteria. Profile edits apply
only to Listings and its report navigation. The historical sales filters
stay separate. Unpriced homes bypass price limits only if explicitly
included. A fee limit excludes homes with missing fees. `POST /api/listings` requires a same-origin JSON request. It returns
individual apartment details or a page of at most ten homes. It excludes
projects, raw source text and photos. The import action looks for the listing
locally before the historical sales lookup. Prices shown during bidding stay
out of the valuation. Confirm availability and viewings with the agent.
No listing is added to the sales history or used to retrain a model.

## Pin the offline comparison

Use the same `web/` source and build command for both editions. Keep all private
files outside `web/` and leave `FOLIO_SYNTHETIC` unset for real data. Set the
loopback options above and these server-only variables together.

| Setting | Value |
| --- | --- |
| `FOLIO_SNAPSHOT` | Path to the authorized JSON array of sales |
| `EVI_LOCAL_MANIFEST` | Path to the reviewed local release manifest |
| `EVI_LOCAL_MANIFEST_SHA256` | SHA-256 of those exact manifest bytes, pinned separately |

The manifest contains the predictor's `package_version`, full `commit_sha`,
`valuation_recipe`, a `models` object mapping both model IDs to SHA-256 strings,
and the exact `component_sha256` map. Include `snapshot` with `sales` (row count),
`through` (YYYY-MM-DD) and `sha256`, plus `version` and `notes` for the UI.
Use the release records to set these values independently of the running
service. See the [synthetic example](../web/src/lib/__tests__/local-release.test.ts).

Restart after changing files. Check `/api/health` before using the app.
A mismatch returns 503. Check the release and the service independently before
changing a pin. The local edition disables the separate reference pages and
value analysis API. With the three settings absent the regular data sources apply.
