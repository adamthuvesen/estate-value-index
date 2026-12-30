# Share the physical estimate between both valuation routes

Accepted for local use. Supersedes [ADR 0004](0004-monthly-valuations.md).

Use a single physical LightGBM to estimate the price independently of the
seller’s strategy. On homes with an ask, a second LightGBM uses the gap
between that estimate and the ask. Feed the same physical comparison to
the bid calibration. Apply final location and market adjustments only to
the independent route. This avoids separate price-band specialists and
makes it possible to give a valuation without any asking-price signals.

Training the bid estimator requires historical physical estimates made
without knowing the sale. Earlier predictions and corrections therefore
use monthly cutoffs and a 30-day delay. This costs more at training time.
Each artifact stores the physical estimator so a single route can serve
without fetching another model. The two artifacts share a training cutoff
and the same fitted physical model.

Keep the tiered reader isolated for rollback. Regenerate older monthly
artifacts as a pair. Model files contain private location and transaction
history. Local evaluation is retrospective and does not authorize rollout.
See the [training contract](../ml-and-models.md).
