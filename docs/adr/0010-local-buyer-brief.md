# Keep the buying plan and prospective evaluation separate from pricing

Accepted for the private local trial. This extends [ADR 0009](0009-local-model-comparison.md).
The standard models, production configuration and data sources are unchanged.

## Buyer’s brief

Apply the user's home criteria. Keep unpriced homes in a separate view when
their independent estimate fits the price range. Within the selected price
range, separate homes whose asking price meets the buyer's target from homes
that would need a lower price. Include higher asks on watch when the
independent estimate is in range. Rank the review group by the difference
between target and listing-aware estimate. Put unreliable locations and
large one-sided gaps last. A gap of at least 500,000 SEK from the listed
estimate up to the independent estimate prompts additional checks. This
exploratory flag never changes either price or confidence.

The editable target discount starts at 3%. Cap the target and the walk-away
scenario at both the independent value and the purchase ceiling less any
renovation reserve. Round the opening scenario down to the simulator step
after limiting it to the target and a verified ask, if known. Only a
deliberate action transfers a scenario into the draft. The user can test bids
outside these scenarios. They imply no probability of acceptance.

Use verified local files to identify possible association names and building
floor counts. Label them for verification. Keep BRF interest sensitivity,
area-based debt scenarios and viewing notes separate from valuation.
Keep buyer entries in memory, keyed to the home, until tab reload or close.

## Prediction tracker

The local adapter watches the authorised EVI catalogue and imports completed
sale files. It does not collect listings or contact upstream services.
Pin the source snapshot and model components, verify the listing identities
and route inputs, and recheck the catalogue and release before committing a scan.
Record revisions and actual observation times in append-only SQLite tables.
Never backdate a forecast to the listing date. Publish only the latest local
projection by atomic rename. Serve the brief only within the restricted
loopback listing API after checking model and snapshot identities.

Score the first independent observation and the first verified priced
observation separately. Match only confirmed transactions with a consistent
listing URL namespace, address, size and room count. Exclude duplicates,
ambiguous matches and observations made on or after the Stockholm sale day.
A disappearance does not establish a sale. Preserve original search eligibility
for each route. Evaluate the gap flag using both estimates recorded together
at the first priced observation. Show no accuracy figure without outcomes.

Keep private adapters, forecasts, identity information, experiment results,
snapshots and fitted models outside the source tree.
