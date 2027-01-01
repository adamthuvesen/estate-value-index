# Use one web build for local and standard data

Accepted. This refines the boundary in [ADR 0010](0010-local-buyer-brief.md).

The web application previously needed a private copy of several routes to
support an offline trial. A fix to one copy could miss the other. Keep the
generic file reader, route guards and version checks in the tested web source.
Keep private adapters that prepare the files, model code for the trial, release
manifests, launchers, personal data and trained artifacts outside that source.

The local release manifest pairs the sales archive with both expected models
and the complete component set. Verify the archive once per process and the
running predictor for each valuation. Refuse incomplete configurations and
version mismatches. Rebuild or restart on a new release. The standard path
requires no local manifest and keeps the existing data and API contracts.
