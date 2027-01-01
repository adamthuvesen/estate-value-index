# Review Vasastan neighbourhoods separately from stored area names

Superseded by [ADR 0007](0007-districts-and-neighbourhoods.md). The instructions below describe the historical pilot.

A broker can describe the same location with a broad area or a smaller
neighbourhood. Let buyers inspect a draft set of informal polygons, see how
many records fall near the lines and test coordinates before adopting any
geographic grouping. The drawing is approximate. Both the neighbourhoods
and the outer perimeter need review against a trusted street map.

Set `EVI_VASASTAN_PREVIEW=1` on the local web server to enable
`/areas/vasastan` and the link from Areas. The flag defaults to off.
The browser receives aggregate counts and proposed geometry. Only the
geometry is in the GeoJSON download. Keep private snapshots out of git.

Use the same sales period, apartment profile and room filters as Areas.
Consider Stockholm municipality before applying any area-name filter.
Count all available apartment listings separately. Hold out points within
20 metres of either side of a line, including the perimeter. The threshold
is a review choice. If a location is missing, use only explicit pilot aliases.
Leave ambiguous cases unresolved.

The pilot leaves ingestion, the existing area forms in `areas.py`,
live market grouping and model inputs unchanged. Revisit the canonical area
contract before any wider rollout.
