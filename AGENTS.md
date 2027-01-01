# AGENTS.md

**estate-value-index** predicts Swedish real estate values: authorized listing
ingestion -> BigQuery -> LightGBM -> Next.js + FastAPI. Python 3.14 via **uv**;
Node 24 for `web/` and just for project commands. The `evi` CLI and GitHub Actions are the only orchestrators.

Domain terms are in `GLOSSARY.md` and decisions in `docs/adr/`. A change that adds, renames, or redefines a term, or reverses a decision, updates them in the same commit.

Prevent mistakes in the design first. Use types and fast local checks for
remaining constraints, then verify real workflows. Reserve prose for decisions
and review for judgment calls.

## Commands

```bash
uv sync --all-extras    # setup: Python environment
npm ci --prefix web     # setup: web dependencies
web/node_modules/.bin/playwright install chromium --only-shell   # browser for verification
just check web          # web-only edits, including generated API types
just check python       # Python-only edits
just check              # lint, format, types, tests; CI runs the same
just fix                # apply safe automatic fixes
just verify             # select relevant CLI, API and browser checks
just slow               # full suite with the coverage gate, plus the web build
just types              # regenerate web/src/lib/generated/api-types.ts
```

Prove user-facing changes with the `verify-estate-value-index` skill in
`.agents/skills/verify-estate-value-index` (`just verify all`).

`evi --help` lists the pipeline steps. Config precedence: environment -> `.env`
-> the defaults in `src/estate_value_index/utils/settings.py`.

## Layout

- `src/estate_value_index/`: `cli/` entry points, `analytics/`, `ml/`, `ingestion/`, `areas.py`, `utils/`
- `api_server.py`: FastAPI prediction service
- `web/`: Next.js app and API routes
- `vertex_ai/`: Vertex AI trainer container
- `.github/workflows/`: `ci.yml`, `ml-pipeline.yml`, `deploy.yml` (the one deploy path)
- `schemas/`: BigQuery schemas
- `tests/conftest.py`: shared fixtures

Guides: [architecture](docs/architecture.md), [data pipeline](docs/data-pipeline.md),
[ML and models](docs/ml-and-models.md), [API, web, deploy](docs/api-web-deploy.md).

## Enforced Rules

| Rule | Enforced by |
| --- | --- |
| Spending money or writing to production refuses without approval | `src/estate_value_index/utils/approval.py::require_approval`, `tests/utils/test_approval_gates.py::test_require_approval_refuses_with_system_exit` |
| Module layers import in one direction | `pyproject.toml::Layers` |
| Verification detects edits to already modified files | `tests/test_verifier.py::test_checkout_guard_detects_second_edit_and_tracks_rename` |
| Web changes select browser verification | `tests/test_verifier.py::test_web_change_selects_browser` |
| Standalone entry points obey the same import restrictions | `tests/test_boundaries.py::test_standalone_entry_points_obey_import_contracts` |
| Only `cli/vertex_train.py` starts a process | `pyproject.toml::Process modules` |
| Only the owner modules use network clients | `pyproject.toml::Network clients` |
| Only the owner modules import Google Cloud SDKs | `pyproject.toml::Google Cloud SDKs` |
| Raw listings, derived data, and trained models stay out of git | `.gitignore::data/raw/booli/*`, `.gitignore::web/models/*` |
| Training and evaluation respect `sold_date` chronology | `tests/ml/test_temporal_leakage.py::test_validate_temporal_leakage_rejects_boundary` |
| BigQuery SQL uses bound parameters | `tests/utils/test_no_unsafe_sql.py::test_no_unreviewed_dynamic_sql` |
| One bad listing row stops the BigQuery load | `src/estate_value_index/ingestion/listing_row.py::validate_listing_rows` |
| Listing lookups and report keys preserve the Booli URL namespace | `web/src/app/api/listings/__tests__/identity.test.ts::preservesListingNamespace` |
| Tracker capture and settlement preserve listing identity | `tests/test_evi_tracker.py::test_catalogue_and_settlement_preserve_url_namespace` |
| Area names have one owner and fixed forms | `tests/test_areas.py::test_area_forms_match_the_replaced_implementations` |
| The API refuses a model with a missing or different package version | `api_server.py::_check_package_version`, `tests/api/test_model_integrity.py::test_load_all_models_refuses_a_different_package_version` |
| The API refuses a model whose `.sha256` sidecar does not match | `api_server.py::_verify_model_integrity` |
| Web TypeScript types match the Pydantic models | `justfile::types-check` |

## Limits code cannot enforce

- Never approve a spend or production write yourself. The user approves it.
- Use `--dry-run` on CLIs that support it when the outcome is uncertain.
- Put model metrics, experiment results, and research notes in `docs/internal/`
  (git-ignored, absent on a fresh clone), never in the public docs tree.
- Models sync from GCS at startup and are not baked into the image. `GCS_ENABLED`
  differs across CI, dev, and prod: [docs/api-web-deploy.md](docs/api-web-deploy.md).
