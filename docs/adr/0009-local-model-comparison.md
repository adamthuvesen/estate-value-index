# Compare local valuation models with a fixed reference

Accepted for a local trial. This extends [ADR 0008](0008-local-valuation.md).
The standard API models and production defaults stay unchanged.

Keep the unrounded v1 estimates as shared inputs. Evaluate both routes in
historical time order, with the original delay on usable sales. Verify each
candidate against archived forecasts before use. Pin the components in the
local web service and identify the trial through API health. Keep the private
scorer, sales, fitted artifacts and results outside source control.

For independent estimates, average v1 and a tree model of local comparable
sales. Use this trial point only for a verified building match with reliable
coordinates. Otherwise display it alongside the v1 estimate. Only a verified
offline listing can supply an address through the web service. Drop manual
titles and bypass address matching after location edits. No independent
model receives the ask.

For listed homes, show a specialist estimate alongside the v1 point. It
uses both original estimates. Keep v1 as the primary estimate for this route.
Missing asks stay missing. Keep v1 bands, confidence and budget checks tied
to their original reference, even if a trial estimate falls outside the band.
Require fresh, uncapped outcomes before promoting a model beyond this trial.

Describe bidding pressure using the gap between a positive ask and the
independent v1 estimate. Restrict it to the studied profile and locations.
It provides neither live auction information nor individual probabilities.
The interactive comparable sales are a separate selection. Rank by recency,
distance, size and available layout information before limiting the set.
Reordering the selected sales leaves the estimate and test bid unchanged.

Show the mix-adjusted index alongside raw median changes for the same
sample. State the time coverage and sample limitations. The chart follows
region and period only. It never feeds back into the valuation models.
