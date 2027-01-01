"use client";

import { locate } from "@/lib/geography";
import { Harbour } from "./harbour";
import { cashFlow } from "./finance";
import { Assumptions, CostBar, PlanLabel } from "./cost";
import Link from "next/link";
import { applyListing } from "@/lib/listing-prefill";
import { askingPrice, band, firstBid, kr, signed } from "./model";
import { HomeForm } from "./home-form";
import { useWorkspace } from "./session";
import { Icon, IconButton } from "./ui";

export function Entry({ area, municipality }: { area: string; municipality: string }) {
  const { report, edition, open } = useWorkspace();
  const blank =
    area || municipality
      ? { ...applyListing(report.input, {}), property_type: "Lägenhet", area, municipality }
      : undefined;
  return (
    <section className="entry">
      <div>
        <div className="eyebrow">Valuation · Stockholm</div>
        <h1>{area ? "Value a home in " + area : "Home details"}</h1>
        <p>
          {area
            ? "Enter a home’s details to compare it with sales in this area."
            : municipality
              ? "Enter the area as shown on the listing to start a new valuation."
              : "Edit this report, or use Change home to import a different listing or start from scratch."}
        </p>
        <p>
          Leave the ask blank for an independent estimate. With an asking price, you can compare
          both models.
        </p>
        <Link href="/" className="link">
          <Icon name="back" />
          Return to report
        </Link>
        <Harbour variant={3} />
      </div>
      <HomeForm
        current={report}
        initial={blank}
        areas={edition.areas}
        open={open}
        editing
        synthetic={edition.synthetic}
        local={edition.listings}
      />
    </section>
  );
}

export function Shortlist() {
  const {
    saved,
    save,
    report,
    open,
    bids,
    choose,
    plan,
    edition,
    monthly,
    setMonthly,
    source,
    setSource,
  } = useWorkspace();
  const rows = saved.map((home) => {
    const ask = askingPrice(home.input),
      draft = bids[home.key],
      estimate = home.estimates.no_list_price?.center;
    const price =
      source === "estimate" ? estimate : source === "ask" ? ask : (draft ?? ask ?? estimate);
    const label =
      source === "estimate"
        ? "Independent"
        : source === "ask"
          ? "Ask"
          : draft
            ? "Draft"
            : ask
              ? "Ask"
              : "Independent";
    return {
      home,
      price,
      label,
      flow: price ? cashFlow(price, home.input.monthly_fee, plan) : null,
    };
  });
  const comparable = rows.filter((row) => row.flow?.total != null);
  const highest = Math.max(1, ...rows.map((row) => row.flow?.total ?? row.flow?.subtotal ?? 0));
  const lowest = Math.min(...rows.map((row) => row.flow?.total ?? Infinity));
  const prices = saved
    .flatMap((r) => [
      askingPrice(r.input),
      r.estimates.no_list_price?.min,
      r.estimates.no_list_price?.max,
      bids[r.key],
    ])
    .filter((n): n is number => n != null);
  const low = Math.min(...prices, 6e6) - 200000,
    high = Math.max(...prices, 9e6) + 200000;
  const at = (value: number) => (100 * (value - low)) / (high - low) + "%";
  const included = saved.some((r) => r.key === report.key);
  return (
    <section className="explore savedPage">
      <div className="folioHeading">
        <div>
          <div className="eyebrow">Your session · {saved.length} saved</div>
          <h1>Shortlist</h1>
        </div>
        <Harbour variant={2} />
        {edition.listings ? (
          <Link className="primary" href="/listings">
            Browse listings <Icon name="arrow" />
          </Link>
        ) : (
          <button className="primary" onClick={choose}>
            Another home <Icon name="plus" />
          </button>
        )}
      </div>
      {!included && (
        <div className="addCurrent">
          <span>
            Current report　 <b>{report.name}</b>
          </span>
          <button className="link" onClick={() => save(report)}>
            <Icon name="book" />
            Save this home
          </button>
        </div>
      )}
      {saved.length === 0 ? (
        <div className="quietEmpty">
          <h2>Which homes are worth a second look?</h2>
          <p>Save a home to compare asking prices, monthly fees and your test bids on one scale.</p>
          <Link className="link" href="/">
            See current report <Icon name="arrow" />
          </Link>
        </div>
      ) : (
        <>
          <div className="compareTools">
            <div className="toggle">
              <button aria-pressed={!monthly} onClick={() => setMonthly(false)}>
                Prices & bids
              </button>
              <button aria-pressed={monthly} onClick={() => setMonthly(true)}>
                Monthly payments
              </button>
            </div>
            {monthly && (
              <>
                <label className="pick">
                  <select
                    aria-label="Monthly comparison basis"
                    value={source}
                    onChange={(event) => setSource(event.target.value as typeof source)}
                  >
                    <option value="draft">Draft, ask or estimate</option>
                    <option value="ask">Asking price</option>
                    <option value="estimate">Independent estimate</option>
                  </select>
                </label>
                <Assumptions />
              </>
            )}
          </div>
          {monthly ? (
            <div className="monthlyTable">
              <PlanLabel />
              <div className="moneyKey">
                <span>Interest</span>
                <span>Repayment</span>
                <span>Monthly fee</span>
              </div>
              {rows.map(({ home, price, label, flow }) => (
                <div key={home.key} className="savedHome">
                  <div>
                    <button className="openSaved" onClick={() => open(home)}>
                      {home.name}
                      <Icon name="arrow" />
                    </button>
                    <small>
                      {home.input.living_area} m² · {locate(home.input).key}
                    </small>
                    <p>{price ? label + " · " + kr(price) : "Price unavailable"}</p>
                  </div>
                  {flow ? (
                    <>
                      <div>
                        <b className="outlay">
                          {kr(flow.total ?? flow.subtotal)}
                          {flow.total === null ? " + fee" : "/mo"}
                        </b>
                        <CostBar scale={highest} flow={flow} />
                        <small>
                          {kr(flow.interest)} + {kr(flow.principal)} +{" "}
                          {flow.fee === null ? "unknown fee" : kr(flow.fee)}
                        </small>
                      </div>
                      <div>
                        <small>Down payment</small>
                        <p>{kr(flow.cash)}</p>
                        <small>
                          {flow.total === null
                            ? "Fee unknown"
                            : flow.total === lowest
                              ? comparable.length > 1
                                ? "Lowest total"
                                : ""
                              : "+" + kr(flow.total - lowest) + "/mo vs lowest"}
                        </small>
                      </div>
                    </>
                  ) : (
                    <>
                      <p>No {source === "ask" ? "asking price" : "estimate"} available</p>
                      <span />
                    </>
                  )}
                  <button className="link" onClick={() => open(home, "bids")}>
                    Test bid <Icon name="arrow" />
                  </button>
                </div>
              ))}
              <p className="endnote">
                First month, before tax relief, insurance and utilities.{" "}
                {source === "draft" &&
                  "With no draft, the comparison uses the ask, then the independent estimate. "}
                Homes with an unknown fee are excluded from total comparisons.
              </p>
            </div>
          ) : (
            <>
              <div className="keyline">
                <span>
                  <i className="swatch" />
                  Independent{" "}
                  {saved.some((home) => home.estimates.no_list_price?.insights?.comparison) &&
                    "v1 "}
                  historical band
                </span>
                <span>
                  <i className="askPin" />
                  Asking price
                </span>
                <span>
                  <i className="bidPin" />
                  Your draft bid
                </span>
              </div>
              {saved.map((r) => {
                const ask = askingPrice(r.input),
                  e = r.estimates.no_list_price,
                  amount = bids[r.key];
                const bid = amount ?? firstBid(r);
                const size = Number(r.input.living_area);
                return (
                  <div className="savedHome" key={r.key}>
                    <div>
                      <button className="openSaved" onClick={() => open(r)}>
                        {r.name}
                        <Icon name="arrow" />
                      </button>
                      <small>
                        {locate(r.input).key} · {size} m²{" "}
                        {r.input.rooms && "· " + r.input.rooms + " rooms"}{" "}
                        {r.input.floor && "· Floor " + r.input.floor}{" "}
                        {r.demo !== undefined && "· Example"}
                      </small>
                      <p>
                        {r.input.monthly_fee
                          ? kr(+r.input.monthly_fee) + " per month"
                          : "Fee unknown"}
                      </p>
                    </div>
                    <div className="savedBand">
                      <span>{e ? band(e) + " kr" : "Estimate unavailable"}</span>
                      <div className="commonAxis">
                        {e && (
                          <i style={{ left: at(e.min), right: "calc(100% - " + at(e.max) + ")" }} />
                        )}
                        {ask && <b style={{ left: at(ask) }} />}
                        {amount != null && <em style={{ left: at(bid) }} />}
                      </div>
                      <small>
                        {ask
                          ? "Ask " + kr(ask) + " · " + kr(ask / size) + "/m²"
                          : "No asking price"}
                      </small>
                    </div>
                    <div className="savedDraft">
                      <button className="link" onClick={() => open(r, "bids")}>
                        Test bid <Icon name="arrow" size={14} />
                      </button>
                      <strong>{amount == null ? "No draft" : kr(bid)}</strong>
                      <small>{amount != null && ask ? signed(bid - ask) + " vs ask" : ""}</small>
                    </div>
                    <IconButton label={"Remove " + r.name} icon="close" onClick={() => save(r)} />
                  </div>
                );
              })}
            </>
          )}
        </>
      )}
      <p className="endnote">
        Saved homes and test bids stay in this tab until you reload or close it. Historical bands
        have no coverage guarantee.
      </p>
    </section>
  );
}
