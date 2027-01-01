# Keep the Booli URL namespace with a listing

Accepted. The tracker distinguishes `annons/42` from `bostad/42`. The app uses
the canonical catalogue URL as the key for previews, saved reports, bids and
reserves. URL lookups compare both the namespace and numeric ID. Query links
without a namespace need a unique match.

The tracker joins on the URL path. Keep the URL out of the stored inputs
so an unchanged listing keeps its original forecast revision. When numbers
collide, key the entire Brief by URL. Older readers can still use numeric
keys for unambiguous snapshots.

Clients supply the URL separately to match a street locally. The model receives neither the URL
nor the ID. An ID-only tracker request can match one catalogue entry at most.
Ambiguous numeric IDs cannot attach a building lead or a forecast.

Historical prefill requires a verifiable namespace from the sale URL. The
training export in `scripts/sold_replay.py` retains only the last segment of
the source URL. Those rows still support market analysis, but the web app
cannot safely use them for URL prefill. Look up an active listing first and
offer manual entry if verification fails. Exclude possible self-matches from
comparables when the namespace is unknown.
