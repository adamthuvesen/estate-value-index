# Estate Value Index

Predicts sale prices for Swedish residential listings. This file fixes the names the code, the BigQuery schema, and the web app share.

## Language

**Listing**:
One property advertised on Booli. The URL namespace and numeric ID together identify a listing in the app. For example, `annons/42` and `bostad/42` are distinct. The warehouse stores `listing_id` in `booli_raw.listings` (`schemas/bq_raw_listings.json`). A sold listing is both a listing and a sale.
_Avoid_: Ad, property record

**Sale**:
A listing that has a `sold_price` and a `sold_date`. Training uses sales only. `sold_date` orders all evaluation.
_Avoid_: Transaction, deal

**Valuation**:
The model's predicted sale price for a listing, in SEK. The API returns it with either range factors (`estimate_range_factors`) or local valuation details (`valuation_insights`) when available. In the value analysis it is `predicted_price`.
_Avoid_: Prediction price, appraisal

**Value analysis**:
The derived web file (`value_analysis.json`) that scores every sale: valuation against `sold_price`, with a delta and an `is_undervalued` flag. Built in `analytics/value_analysis.py`.
_Avoid_: Value finder

## Places

**Area**:
The source location label in the `area` column. `areas.py` owns its Booli token, cleaned name, model slug (`normalize_area_for_model`) and display name. Keep the recorded area when predicting a value.

**District**:
An EVI grouping for exploring homes and sales, such as Vasastan. A district can cover a broader market or a neighbouring municipality. Each sale contributes at most once to its district total.

**Neighbourhood**:
An informal, mapped part of a district, such as Birkastan in Vasastan. An uncertain location may have a district alone. The 20 m review band holds out locations close to an edge. See [ADR 0007](docs/adr/0007-districts-and-neighbourhoods.md).

**Municipality**:
The kommun that contains an area, the `municipality` column. Larger than an area.

## Prices

**Ask price**:
The price a listing is advertised at. The canonical name is `listing_price`: it is the BigQuery column, the API field, and a model feature. `ask_price` appears only in the module `ml/ask_price.py`, which masks ask-price signals for the no-list-price model. `list_price` is not used in Python. The web app has `listPrice` and `listingPrice` in one place each, as spelling drift.
_Avoid_: `list_price`, `asking_price`

**Price per sqm**:
Price divided by `living_area`. The canonical name is `price_per_sqm` (BigQuery column, feature, Python). `ppsqm` is the shorthand in feature statistics and context fields (`area_ppsqm_stats`, `micro_area_ppsqm_median`). `pricePerSqm` is the camelCase form in the web app. All three mean the same thing. The code does not rename them.
_Avoid_: `ppsqm` in new column names, price per m2

## Modeling

**Feature context**:
The information a model saves to rebuild its inputs at prediction time. A monthly snapshot (`ComparableSales` in `ml/features/comparables.py`) freezes the eligible prior sales and market period. Older artifacts use `FeatureEngineeringContext`.
_Avoid_: Feature cache

**Feature set**:
The fixed inputs for a model. `no_list_price_v3` uses physical, comparable and market data. `with_list_price_v3` compares the ask with the same independent estimate. Older artifacts have different feature contracts.
_Avoid_: Feature subset, feature config

**Production model**:
One of two API routes, `no_list_price` and `with_list_price`. Automatic routing picks the latter only for a positive `listing_price`. Both artifacts include the same physical estimator. The asking-price artifact also contains the bid estimator.

**Neighbourhood v1**:
The optional local valuation method described in [ADR 0008](docs/adr/0008-local-valuation.md). It combines model estimates separately for homes with and without a known asking price.

**Neighbourhood v2 trial**:
The optional local comparison in [ADR 0009](docs/adr/0009-local-model-comparison.md). It shows a matched-home independent blend or a listed specialist alongside the corresponding v1 reference. The reference owns the historical band and confidence grade.

**Bidding pressure**:
A qualitative comparison of the ask with the independent v1 value for an eligible home. The label describes price positioning without predicting a bidder count or chance of winning.

**Mix-adjusted index**:
A series of compounded monthly price changes that accounts for observed differences between homes sold in different months. The market page compares it with changes in the same sample’s median price per square metre.

**Buyer’s brief**:
A local view of priced and unpriced homes selected using the buyer’s criteria and offer scenarios. See [ADR 0010](docs/adr/0010-local-buyer-brief.md).

**Offer plan**:
Editable scenarios for an opening offer, target and walk-away limit. A renovation reserve reduces the available purchase budget. A target discount applies to independent value. Neither changes the forecast.

**BRF**:
A Swedish housing cooperative (bostadsrättsförening). Its debt and interest sensitivity can inform fee scenarios when supplied from an annual report.

**Prediction tracker**:
The local register of timestamped predictions and matched sale outcomes. Its forward test compares forecasts made before the sale day with verified outcomes, separately for independent and listed models.

**Adaptive historical band**:
A range around the reference estimate whose width depends on the home and past valuation errors. The bounds in `valuation_insights` are absolute amounts in SEK. Coverage for an individual home is unknown.

**Purchase ceiling**:
The maximum price a buyer sets for the current browser tab. The budget check compares this ceiling with the selected estimate and the top of the reference historical band before display rounding. The ceiling has no effect on the predictions.

**Confidence**:
A grade for the estimated risk of a valuation missing the final sale price by more than 500,000 SEK in either direction. A higher grade means lower estimated risk. The grade is unavailable without a reliable map point.

**Independent estimate**:
The sale price estimated without any asking-price inputs. In the standard production models, the bid model compares the unadjusted estimate to the asking price. Only the independent route applies the final market, neighborhood and layout adjustments.

**Local release manifest**:
The private file that pairs a sales snapshot with the expected model and component digests, code version and valuation recipe. The web service verifies it before using the offline comparison. See [local setup](docs/api-web-deploy.md#pin-the-offline-comparison).

**Package version stamp**:
The installed `estate-value-index` version, written to each model's metrics file as `package_version`. The API refuses a model without a matching stamp.

**Commit SHA**:
The git commit training ran from (`GITHUB_SHA`, else `git rev-parse HEAD`, else `unknown`), written to the metrics file as `commit_sha`. `/health` reports it. It records provenance; the API does not check it.

**Data fingerprint**:
The row count, newest `sold_date`, and content hash of the training frame, written to the metrics file as `data_fingerprint`. It identifies the data a model trained on. `ml/data_fingerprint.py`.

## Source

**Booli**:
The Swedish listing site and source of listing data. Access is through a signed API or authorized export. Raw Booli strings (`Type · Area · Municipality`) are parsed in `areas.py` and `ingestion/`.
