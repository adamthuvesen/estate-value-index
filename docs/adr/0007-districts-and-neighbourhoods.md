# Group local market reports by district and neighbourhood

Accepted for local EVI use. Supersedes [the Vasastan preview](0006-vasastan-preview.md).

The same street can appear under many broker labels. Use one district and
at most one neighbourhood per sale or listing. Keep the original area for
ingestion, model features and recorded home inputs. Grouping lives in the
web app. Forecasts and model artefacts stay unchanged.

Use the municipality to scope the search. Check recorded sale coordinates
or the listing's approximate building match against the EVI polygons.
Keep points within 20 metres of a line at district level. If a valid point
falls outside coverage, allow a district fallback only. With no usable
coordinates, use an explicit neighbourhood alias when unambiguous. Parish
names can be broader than a neighbourhood. Leave unresolved rows under
their recorded label in the entire region.

Each district median uses all its matching sales directly, including those
without a neighbourhood. Apply the same profile, rooms and period to maps
and reports. Listing counts on a map cover the available listing snapshot.
For comparables prefer nearby sales, then the same neighbourhood, then the
district. Show no distance for an area fallback.

The district maps at `/areas/[district]` replace the preview flag. The
hand-drawn boundaries approximate residential areas for buyers. Coverage
can be partial, especially outside the inner city. Do not infer official
limits or exact building locations from them. The 20 m threshold is a
review choice. Map drawing, point tests and WGS84 GeoJSON use the same
geometry. Exports contain only proposed geometry and descriptive metadata.

When changing a boundary, review both sides against local street and
location evidence, update the affected map revisions and check all layers
for crossings. Test label ownership, edge handling, report URLs and totals.
Keep raw records and local audit results outside version control.
