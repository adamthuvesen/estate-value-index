import { Monthly } from "./cost";
import { useEffect, useRef, useState } from "react";
import { formatNumber } from "@/lib/format";
import type { Sale } from "@/lib/comparables";
import {
  askingPrice,
  band,
  kr,
  limits,
  median,
  million,
  roundBid,
  signed,
  step,
  type Basis,
  type Report,
} from "./model";
import { useWorkspace } from "./session";
import { Icon, IconButton } from "./ui";

interface BidProps {
  report: Report;
  basis: Basis;
  bid: number;
  setBid: (v: number) => void;
  sales: Sale[];
  selected?: Sale;
  hover: number | null;
  onHover: (id: number | null) => void;
  explain: () => void;
  edit: () => void;
  details: (sale: Sale) => void;
  locate: () => void;
}
export function Bid({
  report: r,
  basis,
  bid,
  setBid,
  sales,
  selected,
  hover,
  onHover,
  explain,
  edit,
  details,
  locate,
}: BidProps) {
  const { anchor, plan, bids, resetBid } = useWorkspace();
  const { lo, hi, at } = limits(r, anchor?.amount),
    e = r.estimates[basis],
    ask = askingPrice(r.input),
    size = +r.input.living_area,
    over = bid > plan.ceiling;
  const plot = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(300);
  useEffect(() => {
    const node = plot.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const med = median(sales),
    diff = med ? 100 * (bid / size / med - 1) : 0;
  const edge = e ? Math.max(e.min - bid, bid - e.max, 0) : 0;
  const lanes: number[] = [];
  const points = [...sales]
    .sort((a, b) => a.pricePerSqm - b.pricePerSqm)
    .map((s) => {
      const value = s.pricePerSqm * size,
        x = ((value - lo) * width) / (hi - lo);
      let lane = lanes.findIndex((last) => x - last >= 26);
      if (lane === -1) lane = lanes.length;
      lanes[lane] = x;
      return (
        <button
          key={s.id}
          className={"dot" + (selected === s ? " selected" : "") + (hover === s.id ? " hover" : "")}
          aria-label={s.name + " · " + kr(value) + " at " + size + " m²"}
          title={s.name + " · " + kr(value)}
          onClick={() => details(s)}
          onMouseEnter={() => onHover(s.id)}
          onMouseLeave={() => onHover(null)}
          style={{ left: at(value), top: 71 + lane * 25 }}
        />
      );
    });
  const saleDiff = selected ? bid - selected.pricePerSqm * size : 0;
  const reference = selected?.pricePerSqm ?? med;
  const matchesSale = reference && roundBid(reference * size) === bid;
  return (
    <section className="chapter" id="bids" tabIndex={-1} aria-labelledby="bidHeading">
      <div className="sectionHead">
        <div>
          <h2 id="bidHeading">Test a bid</h2>
          <p className="muted">
            {r.name} · {size} m²{ask !== null && " · Asking " + kr(ask)}
          </p>
        </div>
        <button className="outlineButton" onClick={edit}>
          <Icon name="edit" size={15} /> Enter amount
        </button>
      </div>
      <div className="bidSpread">
        <div className="sim">
          <div className="bidHead">
            <div>
              <div className="eyebrow">
                {anchor?.amount === bid && !selected
                  ? "Test bid · Sale register"
                  : ask === bid
                    ? "Test bid · Asking price"
                    : matchesSale
                      ? selected
                        ? "Test bid · Selected sale"
                        : "Test bid · Local median"
                      : "Your test bid"}
              </div>
              <div className="bid">
                <output id="bid">{formatNumber(bid)}</output> <span>kr</span>
              </div>
            </div>
            <div className="actions">
              <IconButton
                icon="minus"
                label="Lower by 25,000 kr"
                disabled={bid <= lo}
                onClick={() => setBid(bid - step)}
              />
              <IconButton
                icon="plus"
                label="Raise by 25,000 kr"
                disabled={bid >= hi}
                onClick={() => setBid(bid + step)}
              />
            </div>
          </div>
          <div className="instrument">
            <div
              className="bidPlot"
              ref={plot}
              style={{ height: 84 + Math.max(1, lanes.length - 1) * 25 }}
            >
              {e && (
                <div
                  className="band"
                  style={{ left: at(e.min), right: "calc(100% - " + at(e.max) + ")" }}
                />
              )}
              {ask !== null && (
                <div className="askMark" style={{ left: at(ask) }}>
                  <small>Ask</small>
                </div>
              )}
              <div className="actual" style={{ left: at(bid) }} />
              <input
                aria-label="Test bid in kronor"
                aria-valuetext={kr(bid)}
                type="range"
                min={lo}
                max={hi}
                step={1}
                onKeyDown={(event) => {
                  if (!["ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft"].includes(event.key))
                    return;
                  event.preventDefault();
                  setBid(
                    bid + (event.key === "ArrowRight" || event.key === "ArrowUp" ? step : -step),
                  );
                }}
                value={bid}
                id="slider"
                onChange={(event) => setBid(roundBid(+event.target.value))}
              />
              {points}
            </div>
            <div className="ticks">
              {Array.from({ length: 6 }, (_, i) => (
                <span key={i}>
                  {million(lo + (i * (hi - lo)) / 5, (hi - lo) % 500000 === 0 ? 1 : 2)}
                </span>
              ))}
            </div>
            <div className="keys">
              {e && (
                <span>
                  <i />
                  {e.insights?.comparison ? "v1 historical band" : "Historical band"}{" "}
                  <IconButton
                    icon="info"
                    className="info"
                    label="How to read the band"
                    onClick={explain}
                  />
                </span>
              )}
              <span>
                {sales.length > 0 && <i />}
                {sales.length ? "Sales at " + size + " m²" : "No matching sales"}
              </span>
              <span>M kr</span>
            </div>
          </div>
          <div className="bidShortcuts">
            {ask !== null && (
              <button onClick={() => setBid(ask)} aria-pressed={bid === ask}>
                At ask
              </button>
            )}
            {e && (
              <button onClick={() => setBid(e.center)} aria-pressed={bid === e.center}>
                At estimate
              </button>
            )}
            {med && (
              <button
                onClick={() => setBid(roundBid(med * size))}
                aria-pressed={bid === roundBid(med * size)}
              >
                Sales median
              </button>
            )}
            {bids[r.key] !== undefined && (
              <button onClick={resetBid} className="resetDraft">
                Reset bid
              </button>
            )}
          </div>
          <div className="bidMetrics">
            <div>
              <small>Versus ask</small>
              <b>{ask ? signed(bid - ask) : "No ask"}</b>
            </div>
            <div>
              <small>Price per m²</small>
              <b>{kr(bid / size)}</b>
            </div>
            <div>
              <small>
                {over ? "Over" : "Left to"} {plan.ceiling / 1e6} M
              </small>
              <b className={over ? "over" : ""}>{kr(Math.abs(plan.ceiling - bid))}</b>
            </div>
          </div>
        </div>
        <div className="reading bidReading">
          <div className="eyebrow">Reading your bid</div>
          <h2 id="readout" aria-live="polite">
            {!e
              ? "No historical band available."
              : edge
                ? kr(edge) + (bid < e.min ? " below" : " above") + " the band."
                : "Inside the historical band."}
          </h2>
          <p>
            {med
              ? "At " +
                kr(bid / size) +
                "/m², this bid is " +
                (Math.abs(diff) < 0.05
                  ? "in line with"
                  : Math.abs(diff).toFixed(1) + "% " + (diff < 0 ? "below" : "above")) +
                " the median of " +
                sales.length +
                " selected " +
                (sales.length === 1 ? "sale" : "sales") +
                " (" +
                kr(med) +
                "/m²)."
              : "No matching sales. You can still compare the bid with your budget."}
          </p>
          {e && (
            <p className="bandNote">
              {basis === "no_list_price" ? "Independent" : "Listing-aware"}{" "}
              {e.insights?.comparison ? "v1 band" : "estimate"} · {band(e)} kr{" "}
              <IconButton icon="info" className="info" label="Explain estimate" onClick={explain} />
              <br />
              The band reflects past errors. It gives no odds of winning this bid.
            </p>
          )}
          {anchor?.amount === bid && !selected && (
            <p>Based on the {anchor.label} sale, adjusted only for size.</p>
          )}
          {selected ? (
            <div className="referenceSale">
              <button onClick={locate} className="link">
                <Icon name="pin" size={15} />
                {selected.name}
              </button>
              <p>
                {Math.abs(saleDiff) < 500
                  ? "Matches this sale"
                  : "About " +
                    kr(Math.round(Math.abs(saleDiff) / 1000) * 1000) +
                    (saleDiff < 0 ? " below" : " above") +
                    " this sale"}{" "}
                after adjusting to {size} m².
              </p>
            </div>
          ) : (
            <button className="link" onClick={locate}>
              <Icon name="map" size={16} />
              Review sales
            </button>
          )}
        </div>
      </div>
      <Monthly />
    </section>
  );
}
export function BidForm({
  report,
  bid,
  apply,
}: {
  report: Report;
  bid: number;
  apply: (value: number) => void;
}) {
  const { anchor } = useWorkspace();
  const { lo, hi } = limits(report, anchor?.amount);
  const [error, setError] = useState(false);
  return (
    <form
      className="homeForm"
      onSubmit={(event) => {
        event.preventDefault();
        const raw = String(new FormData(event.currentTarget).get("bid")).replace(/\s/g, "");
        if (!/^\d+$/.test(raw) || +raw < lo || +raw > hi) {
          setError(true);
          return;
        }
        apply(+raw);
      }}
    >
      <label>
        {report.name} · Amount in kronor
        <input
          name="bid"
          inputMode="numeric"
          maxLength={14}
          defaultValue={formatNumber(bid)}
          required
          onFocus={(e) => e.currentTarget.select()}
        />
      </label>
      <p>
        Enter any whole amount from {kr(lo)} to {kr(hi)}. The slider moves in 25,000 kr steps.
      </p>
      {error && <p role="alert">Enter a whole amount within this range.</p>}
      <button className="primary">Apply amount</button>
    </form>
  );
}
