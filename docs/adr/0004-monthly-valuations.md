# Fit one monthly LightGBM per asking-price route

Superseded by [ADR 0005](0005-shared-valuation.md) for new fits.

Keep the existing API routing and artifact checks. Train one robust log
sale-to-ask model and one market-normalized price model. Keep the existing
tiered artifact reader for rollback. New fits drop the price-band experts,
blending, residual correction and address histories.

## Why

The simpler pair retains fine-grained location through coordinates, H3
and nearby sales. It can value a listing without parsing its street address.
The asking-price model handles most requests in the historical sale mix.
The fallback trades some precision on listings without an ask for fewer
fits and fewer failure modes. A different request mix can change that choice.

## Alternatives

- Keep the full ensemble. This requires extra estimators, out-of-fold
  weight selection, predicted price gates and residual calibration.
- Keep specialists on missing asks only. Reconsider if that route grows
  or a fresh evaluation shows large errors for expensive homes.
- Use only local medians. Keep this as an independent benchmark.

## Consequences

The [training contract](../ml-and-models.md) specifies how a monthly
snapshot limits both labels and comparable history. Its 30-day lag is
an assumption about availability. Historical sale dates, revised listings
and market data cannot prove what was known at launch.

The private joblib holds a search index and prior-sale facts, including
coordinates, age, size and price per square meter. The ask model also
holds historical sale-to-ask ratios. Treat both artifacts as sensitive.
The context JSON exposes only aggregate counts and dates. Before promotion,
review data rights and artifact access, check freshness and test both routes
on a later cohort. Keep earlier joblib files paired with their matching
code and version stamps. The training change creates no live schedule.
