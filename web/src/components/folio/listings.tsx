"use client";
import type { EstimateRange } from "@/lib/estimate-range";
import { locate } from "@/lib/geography";
import { useEffect, useRef, useState } from "react";
import { initialQuery, type Listing, type ListingQuery, type ListingPage } from "@/lib/listings";
import {
  askingPrice,
  band,
  dateLabel,
  fetchListings,
  kr,
  listingKey,
  listingInput,
  million,
  reportFor,
  scoreHome,
} from "./model";
import { Harbour } from "./harbour";
import { SearchEditor } from "./search-editor";
import { useWorkspace } from "./session";
import { Icon, IconButton, Modal, jump } from "./ui";

function Strip({
  ask,
  estimate: e,
  lo,
  hi,
}: {
  ask: number | null;
  estimate: EstimateRange;
  lo: number;
  hi: number;
}) {
  const at = (v: number) => (100 * (v - lo)) / (hi - lo) + "%";
  return (
    <span aria-hidden="true" className="listingStrip">
      <i style={{ left: at(e.min), width: (100 * (e.max - e.min)) / (hi - lo) + "%" }} />
      {ask && <b style={{ left: at(ask) }} />}
    </span>
  );
}
const scopes = [
  ["profile", "Your search"],
  ["unpriced", "No ask"],
  ["all", "All homes"],
] as const;
const checks = [
  ["viewing", "Viewing"],
  ["balcony", "Balcony"],
  ["lift", "Lift"],
] as const;
const orderBy = [
  ["priority", "Best match"],
  ["price", "Lowest ask"],
  ["unit", "Lowest kr/m²"],
  ["fee", "Lowest fee"],
  ["size", "Largest first"],
];

export function Listings() {
  const { query: q, setQuery, edition, open, save, saved, report } = useWorkspace();
  const [page, setPage] = useState<ListingPage>();
  const [done, setDone] = useState<ListingQuery>();
  const [expanded, toggleFilters] = useState(
    Boolean(q.area || q.status || q.balcony || q.lift || q.viewing),
  );
  const applied = [q.area, q.status, q.viewing, q.balcony, q.lift].filter(Boolean).length;
  const [about, show] = useState(false);
  const [failed, fail] = useState(false);
  const [busy, mark] = useState("");
  const request = useRef<AbortController | null>(null);
  const independent = report.estimates.no_list_price;
  const previewAsOf = independent?.insights?.as_of;
  const [scores, update] = useState<Record<string, EstimateRange | null>>({});
  const range = (home: Listing) =>
    (report.key === listingKey(home) ? independent : undefined) ??
    page?.ranges?.[home.url] ??
    scores[home.url];

  const change = (fields: Partial<ListingQuery>) => setQuery({ ...q, page: 1, ...fields });
  const waiting = q !== done;
  useEffect(() => {
    const c = new AbortController();
    const timer = setTimeout(
      () => {
        void fetchListings<ListingPage>({ ...q, previewAsOf }, c.signal)
          .then((result) => {
            if (!c.signal.aborted) {
              fail(false);
              update({});
              setPage(result);
              setDone(q);
            }
          })
          .catch(() => {
            if (!c.signal.aborted) {
              fail(true);
              setDone(q);
            }
          });
      },
      q.search ? 180 : 0,
    );
    return () => {
      clearTimeout(timer);
      c.abort();
      request.current?.abort();
    };
  }, [q, previewAsOf]);
  useEffect(() => {
    if (!page || waiting || failed) return;
    const c = new AbortController();
    async function preview(rows: Listing[]) {
      for (const home of rows) {
        if (page?.ranges?.[home.url] || (independent && report.key === listingKey(home))) continue;
        const result = await scoreHome(listingInput(home), "no_list_price", c.signal).catch(
          () => null,
        );
        if (c.signal.aborted) return;
        update((old) => ({ ...old, [home.url]: result }));
      }
    }
    void preview(page.items);
    return () => c.abort();
  }, [page, waiting, failed, independent, report.key]);
  async function select(home: Listing, bookmark = false) {
    const key = listingKey(home);
    const item = saved.find((r) => r.key === key);
    if (bookmark && item) {
      save(item);
      return;
    }
    const c = new AbortController();
    request.current = c;
    mark(key);
    try {
      const full = await reportFor(home, c.signal);
      if (!c.signal.aborted) (bookmark ? save : open)(full);
    } finally {
      mark("");
    }
  }
  const totals = { profile: page?.matches, unpriced: page?.unpriced, all: page?.count };
  const prices =
    page?.items.flatMap((h) => {
      const e = range(h),
        ask = askingPrice(h.input);
      return [...(e ? [e.min, e.max] : []), ...(ask ? [ask] : [])];
    }) ?? [];
  const lo = Math.floor(Math.min(5e6, ...prices) / 1e6) * 1e6,
    hi = Math.ceil(Math.max(10e6, ...prices) / 1e6) * 1e6;
  const advance = (n: number) => {
    change({ page: n });
    jump("inventory");
  };
  const filtered = !!(q.search || q.area || q.status || q.balcony || q.lift || q.viewing);
  const reset = () => setQuery({ ...initialQuery, criteria: q.criteria, scope: q.scope });
  return (
    <section className="explore inventory" id="inventory">
      <div className="folioHeading">
        <div>
          <div className="eyebrow">Stockholm　/　Apartments</div>
          <h1>Listings</h1>
        </div>
        <Harbour />
        <div className="asOf">
          <button onClick={() => show(true)}>
            Booli snapshot {page && "· " + dateLabel(page.date)} <Icon name="info" size={14} />
          </button>
        </div>
      </div>
      <div className="scopeBar">
        <div className="scopeChoices" role="group" aria-label="Listing groups">
          {scopes.map(([k, label]) => (
            <button key={k} aria-pressed={q.scope === k} onClick={() => change({ scope: k })}>
              {label} <small>{totals[k] ?? "…"}</small>
            </button>
          ))}
        </div>
        {q.scope === "profile" ? (
          <SearchEditor criteria={q.criteria} apply={(criteria) => change({ criteria })} />
        ) : (
          <small>
            {q.scope === "unpriced"
              ? "Missing or unverified ask · Independent estimates only"
              : "Individual apartments · All stages"}
          </small>
        )}
      </div>
      <div className="controls" data-expanded={expanded}>
        <div className="controlGroup">
          <label className="findHome">
            <Icon name="pin" size={16} />
            <input
              aria-label="Search listings"
              type="search"
              placeholder="Street or area"
              value={q.search}
              onChange={(e) => change({ search: e.target.value })}
            />
          </label>
          <button
            className="filterReveal outlineButton"
            aria-expanded={expanded}
            onClick={() => toggleFilters(!expanded)}
          >
            <Icon name="layers" size={15} /> Filters {applied || ""}
          </button>
          <label className="pick areaSelect">
            <select
              aria-label="Area"
              value={q.area}
              onChange={(e) => change({ area: e.target.value })}
            >
              <option value="">All areas</option>
              {q.area && !page?.areas.includes(q.area) && <option>{q.area}</option>}
              {page?.areas.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
          <label className="pick">
            <select
              aria-label="Status"
              value={q.status}
              onChange={(e) => change({ status: e.target.value })}
            >
              <option value="">All stages</option>
              {["For sale", "Bidding", "Upcoming", "Unconfirmed"].map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="controlGroup features">
          {checks.map(([k, label]) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={q[k]}
                onChange={(e) => change({ [k]: e.target.checked })}
              />
              {label}
            </label>
          ))}
        </div>
      </div>
      <div className="contextLine">
        <div role="status">
          {waiting
            ? "Searching…"
            : failed
              ? "Search unavailable"
              : page?.total + " " + (page?.total === 1 ? "home" : "homes")}
          {filtered && (
            <button className="link" onClick={reset}>
              Clear filters <Icon name="close" size={13} />
            </button>
          )}
        </div>
        <label className="pick">
          <Icon name="sort" />
          <select
            aria-label="Sort listings"
            value={q.order}
            onChange={(e) => change({ order: e.target.value as ListingQuery["order"] })}
          >
            {orderBy.map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {!waiting && failed ? (
        <div className="quietEmpty" role="alert">
          Couldn’t load the snapshot.{" "}
          <button className="link" onClick={() => setQuery({ ...q })}>
            Retry
          </button>
        </div>
      ) : !waiting && !page?.total ? (
        <div className="quietEmpty">
          <h2>No homes match</h2>
          <button
            className="link"
            onClick={() => setQuery({ ...initialQuery, criteria: q.criteria, scope: "all" })}
          >
            Show all listings <Icon name="arrow" />
          </button>
        </div>
      ) : (
        page && (
          <>
            <div className="inventoryRows" aria-busy={waiting} inert={waiting || undefined}>
              <div className="listingGrid listingHead">
                <span>Home</span>
                <span>Details</span>
                <span>Asking price</span>
                <button onClick={() => show(true)}>
                  Independent <Icon name="info" size={13} />
                </button>
                <span className="stripLabels">
                  {lo / 1e6} M <span>{hi / 1e6} M</span>
                </span>
              </div>
              {page.items.map((home) => {
                const k = listingKey(home),
                  input = home.input,
                  ask = askingPrice(input),
                  e = range(home),
                  marked = saved.some((h) => h.key === k);
                const details = [
                  input.living_area + " m²",
                  input.rooms + " rooms",
                  input.floor && "Fl " + input.floor,
                ]
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <div key={k} className="listingRow" data-current={report.key === k}>
                    <button
                      disabled={!!busy}
                      className="listingGrid"
                      onClick={() => void select(home)}
                    >
                      <span className="listingHome">
                        <strong className="activeName">{home.name}</strong>
                        <small>
                          {locate(input).key}　·　{busy === k ? "Valuing…" : home.stage}
                        </small>
                      </span>
                      <span className="listingSpecs">
                        {details}
                        <small>
                          {input.monthly_fee ? kr(+input.monthly_fee) + "/mo" : "Fee unknown"}
                          {home.viewing && " · Viewing"}
                        </small>
                      </span>
                      <span className="listedPrice">
                        <span className="mobileCaption">Ask</span>
                        {ask ? kr(ask) : "No ask"}
                        <small>
                          {ask
                            ? kr(ask / +input.living_area) + "/m²"
                            : home.stage === "Bidding"
                              ? "Unverified"
                              : "Not shown"}
                        </small>
                      </span>
                      <span className="listingBand">
                        <span className="mobileCaption">Independent</span>
                        {e ? band(e) + " kr" : e === null ? "Unavailable" : "Valuing…"}
                        <small>
                          {e && ask
                            ? ask < e.min
                              ? "Ask below band"
                              : ask > e.max
                                ? "Ask above band"
                                : "Ask in band"
                            : e
                              ? million(e.center) + " M estimate"
                              : "Open report"}
                        </small>
                      </span>
                      {e ? <Strip estimate={e} ask={ask} lo={lo} hi={hi} /> : <span />}
                    </button>
                    <IconButton
                      icon="book"
                      label={
                        (marked ? "Remove from shortlist · " : "Save to shortlist · ") + home.name
                      }
                      disabled={!!busy}
                      filled={marked}
                      onClick={() => void select(home, true)}
                    />
                  </div>
                );
              })}
            </div>
            <div className="pagination">
              <button disabled={waiting || page.page === 1} onClick={() => advance(page.page - 1)}>
                <Icon name="back" /> Previous
              </button>
              <small>
                Page {page.page} of {page.pages}
              </small>
              <button
                disabled={waiting || page.page === page.pages}
                onClick={() => advance(page.page + 1)}
              >
                Next <Icon name="arrow" />
              </button>
            </div>
          </>
        )
      )}
      <p className="endnote">
        The band uses past {edition.version.includes("v2") && "v1 "}model errors. The vertical mark
        shows the asking price. Each estimate here excludes the ask.{" "}
        <button className="link" onClick={() => show(true)}>
          How to read this
        </button>
      </p>
      {about && (
        <Modal title="Reading the listings" close={() => show(false)}>
          <p>
            These are individual apartments in the local Booli export
            {page && " of " + dateLabel(page.date)}. Confirm availability, price and viewing times
            with the agent. Missing stage information appears as Unconfirmed.
          </p>
          <p>
            Your price limits apply to published asks. Include unpriced homes to see other matches
            with unknown budgets. A price shown during bidding could be a bid, so those homes appear
            under No ask. Best match prioritises your search, sale stage, building match and
            available details.
          </p>
          <p>
            The independent model never uses the ask.{" "}
            {previewAsOf &&
              page?.ranges &&
              Object.keys(page.ranges).length > 0 &&
              `Matching forecasts from the Brief use the same valuation date (${dateLabel(previewAsOf)}). Opening a report runs the model again. `}
            {edition.version.includes("v2") &&
              "Bands refer to v1. Open a home to compare the v2 trial."}{" "}
            Each band reflects historical errors, not a calibrated prediction interval. Open a home
            for the model inputs and nearby sales.
          </p>
          <p>{edition.notes}</p>
        </Modal>
      )}
    </section>
  );
}
