# Use neighbourhoods and home-specific historical errors in local EVI

Accepted for local use. This changes the local scoring method in
[ADR 0005](0005-shared-valuation.md) and extends the geography in
[ADR 0007](0007-districts-and-neighbourhoods.md) to local valuation.
The standard model pair and production configuration remain unchanged.

An opt-in scorer identifies its recipe and component hashes through health.
Verify the model bundle and matching map revisions before serving it.
Keep the recorded area. Derive district and neighbourhood with the same
boundary rules as the map. Retain the monthly cutoff and observation delay.

When a positive ask is known, prefer the listed estimate. Give the
neighbourhood model three quarters of the weight and the standard listed
model one quarter. Always offer an independent estimate, which combines
the regular and search-profile models equally before a bounded downward
adjustment. Remove the asking price from independent scoring. Default to
that route when the ask is missing.

Show the historical band and confidence grade for the selected route.
Round the band outward for display. Withhold the grade without a reliable
map point. Limit it to medium when the upper band reaches the sales data
ceiling or the listed ask approaches it. These safeguards leave the
valuation unchanged.

For unusually low asks, allow a separate experimental comparison in the
method details. Keep it out of the primary estimate, band and bid simulator.
Require fresh, uncapped outcomes before promoting any model. Keep model
files, training inputs and evaluation results private.
