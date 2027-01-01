import { formatNumber } from "@/lib/format";
import type { ValuationInsights } from "@/lib/prediction-types";
import type { Sale } from "@/lib/comparables";
import {
  askingPrice,
  band,
  dateLabel,
  kr,
  median,
  million,
  signed,
  type Basis,
  type Estimate,
  type Report,
} from "./model";
import { ModelComparison, pressure } from "./model-comparison";
import { Assumptions } from "./cost";
import { useWorkspace } from "./session";
import { Icon, IconButton } from "./ui";

export function Ruler({ ask, estimate: e }: { ask: number | null; estimate: Estimate }) {
  const inc = e.max >= 2000000 ? 200000 : 50000;
  const lo = Math.max(0, Math.floor((Math.min(ask || e.min, e.min) - inc) / inc) * inc);
  const hi = lo + Math.ceil((Math.max(ask ?? e.max, e.max) + inc - lo) / (2 * inc)) * 2 * inc;
  const at = (v: number) => (100 * (v - lo)) / (hi - lo) + "%";
  return (
    <div
      className="ruler"
      role="img"
      aria-label={(ask ? "Asking " + kr(ask) + ", " : "") + "historical band " + band(e) + " kr"}
    >
      <div className="track">
        <div
          className="region"
          style={{ left: at(e.min), right: (100 * (hi - e.max)) / (hi - lo) + "%" }}
        />
        {ask !== null && (
          <div className="needle" style={{ left: at(ask) }}>
            <b
              style={{
                left:
                  ask - lo < (hi - lo) * 0.15
                    ? "2rem"
                    : hi - ask < (hi - lo) * 0.15
                      ? "-2rem"
                      : undefined,
              }}
            >
              Ask {million(ask)} M
            </b>
          </div>
        )}
      </div>
      <div className="ticks">
        {Array.from({ length: 5 }, (_, i) => (
          <span key={i}>{million(lo + (i * (hi - lo)) / 4, inc === 200000 ? 1 : 2)}</span>
        ))}
      </div>
    </div>
  );
}
function Budget({ estimate }: { estimate: Estimate }) {
  const {
    plan: { ceiling },
  } = useWorkspace();
  if (!estimate.insights) return null;
  const point = estimate.point ?? estimate.center;
  const upper = estimate.insights.upper;
  const over = point > ceiling;
  const crossed = upper > ceiling;
  const gap = Math.abs((over ? point : upper) - ceiling);
  const amount =
    gap < 10000 ? "less than 10 000 kr" : "about " + kr(Math.round(gap / 10000) * 10000);
  return (
    <div className="budgetCheck">
      <div role="status" aria-atomic="true">
        <strong data-within={!crossed && !over}>
          {over ? "Estimate over budget" : crossed ? "Band crosses budget" : "Band within budget"}
        </strong>
        <p>
          {over ? "Estimate" : "Top of the band"}{" "}
          {gap === 0 ? "meets" : "is " + amount + (crossed || over ? " above" : " below")} your{" "}
          {ceiling / 1e6} M kr ceiling.
        </p>
      </div>
      <Assumptions label="Edit budget" />
    </div>
  );
}

function Confidence({ info }: { info: ValuationInsights }) {
  const { confidence, limited_location, limited_budget, low_ask } = info;
  const level = limited_location ? "unavailable" : confidence;
  const title = {
    high: "High confidence",
    medium: "Medium confidence",
    low: "Low confidence",
    unavailable: "Confidence unavailable",
  }[level];
  return (
    <div className="estimateTrust" role="status">
      <strong data-confidence={level}>
        {level === "unavailable" ? (
          <Icon name="pin" size={15} />
        ) : (
          <span className="trustScale" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        )}
        {info.comparison && "v1 · "}
        {title}
      </strong>
      <div>
        {limited_location && <p>Without a reliable map point, local evidence is limited.</p>}
        {limited_budget && <p>Few recent sales above 9 M kr are in the data.</p>}
        {low_ask && (
          <p>
            The ask is more than 10% below the independent {info.comparison && "v1 "}estimate.
            Similar homes had larger errors in both directions.
          </p>
        )}
        {!limited_location && !limited_budget && !low_ask && level !== "unavailable" && (
          <p>
            {{ high: "Lower", medium: "Moderate", low: "Higher" }[level]} risk of a miss over
            500,000 kr.
          </p>
        )}
      </div>
    </div>
  );
}

function Context({ sales, report }: { sales: Sale[]; report: Report }) {
  const price = median(sales);
  if (!price)
    return (
      <p>
        {report.comparisons
          ? "There are no comparable sales for this home."
          : "The sales dataset is unavailable."}
      </p>
    );
  const ask = askingPrice(report.input);
  const size = +report.input.living_area;
  const diff = ask ? 100 * (ask / size / price - 1) : null;
  const sample =
    sales.length +
    (report.comparisons?.kind === "area" ? " area" : " nearby") +
    (sales.length === 1 ? " sale" : " sales");
  return (
    <p>
      {ask && diff !== null ? (
        <>
          At {kr(ask / size)}/m², the asking price sits{" "}
          {Math.abs(diff) < 0.05
            ? "in line with"
            : Math.abs(diff).toFixed(1) + "% " + (diff > 0 ? "above" : "below")}{" "}
          the median of {sample}.{" "}
        </>
      ) : (
        <>
          The median of {sample} is {kr(price)}/m².{" "}
        </>
      )}
      For {size} m², that works out to {million(price * size)} M kr.
    </p>
  );
}
type Props = {
  report: Report;
  basis: Basis;
  change: (basis: Basis) => void;
  explain: () => void;
  edit: () => void;
};
export function Valuation({ report: r, basis, change, explain, edit }: Props) {
  const ask = askingPrice(r.input),
    e = r.estimates[basis];
  return (
    <div className="spread">
      <section>
        <div className="sectionHead">
          <div className="eyebrow">
            Estimated sale value{" "}
            <IconButton
              icon="info"
              className="info"
              label="How to read the band"
              onClick={explain}
            />
          </div>
          {ask !== null && (
            <div className="toggle">
              <button
                aria-pressed={basis === "no_list_price"}
                onClick={() => change("no_list_price")}
              >
                Independent
              </button>
              <button
                aria-pressed={basis === "with_list_price"}
                onClick={() => change("with_list_price")}
              >
                With asking price
              </button>
            </div>
          )}
        </div>
        {e ? (
          <>
            <div className="display">
              {e.insights ? formatNumber(e.center) : band(e)} <em>kr</em>
            </div>
            {ask === null ? (
              <div className="difference">
                <span>Independent estimate · No asking price supplied</span>
              </div>
            ) : (
              <div className="difference">
                {signed(e.center - ask)} ({e.center > ask ? "+" : ""}
                {((100 * (e.center - ask)) / ask).toFixed(1)}%){" "}
                <span>vs ask · rounded estimate</span>
              </div>
            )}
            {e.insights?.comparison && <ModelComparison input={r.input} info={e.insights} />}
            <Ruler ask={ask} estimate={e} />
            <div className="legend">
              <i />{" "}
              {e.insights
                ? band(e) +
                  (e.insights.comparison
                    ? " kr · v1 historical band"
                    : " kr · Adaptive historical band")
                : e.fallback && r.demo === undefined
                  ? "Fallback historical band"
                  : "Historical error band"}{" "}
              {!e.insights && "· No coverage guarantee"}
            </div>
            <Budget estimate={e} />
            {e.insights && <Confidence info={e.insights} />}
          </>
        ) : (
          <div className="missing">
            <h3>Estimate unavailable</h3>
            <p role="status">{r.errors[basis]}</p>
            <button className="outlineButton" onClick={edit}>
              Review inputs and retry
            </button>
          </div>
        )}
      </section>
      <section className="reading">
        <div className="eyebrow">Reading the price</div>
        <h2>
          {!e
            ? r.comparisons?.sales.length
              ? "Start with the sales."
              : "Review the home details."
            : !ask
              ? "An independent valuation."
              : ask < e.min
                ? "The ask sits below the band."
                : ask > e.max
                  ? "The ask exceeds the band."
                  : "The ask is inside the band."}
        </h2>
        <Context sales={r.comparisons?.sales ?? []} report={r} />
        <p>
          {basis === "no_list_price"
            ? "The independent model uses the home and its market context. It excludes the asking price."
            : e && r.estimates.no_list_price
              ? "Including the asking price changes the rounded estimate by " +
                signed(e.center - r.estimates.no_list_price.center) +
                "."
              : "The listing-aware model uses the asking price."}{" "}
          {r.input.floor === "1"
            ? "This home is on the first floor. Compare like floors before relying on higher-floor sales."
            : "Compare condition and monthly fees before relying on the price per m²."}
        </p>
        <button className="link" onClick={explain}>
          What shapes the estimate? <Icon name="arrow" />
        </button>
      </section>
    </div>
  );
}
export function Method({ report: r, basis }: { report: Report; basis: Basis }) {
  const e = r.estimates[basis];
  const { edition } = useWorkspace();
  const info = e?.insights;
  const defaults = [
    !r.input.construction_year && "year built 1970",
    !r.input.monthly_fee && "monthly fee 3,000 kr",
    !r.input.days_on_market && "30 days on market",
    !r.input.rooms && "2 rooms",
  ].filter(Boolean);

  return (
    <>
      <small>
        {r.name} · {basis === "no_list_price" ? "Independent" : "Listing-aware"}
      </small>
      {e && (
        <>
          <h3>{band(e)} kr</h3>
          <Ruler ask={askingPrice(r.input)} estimate={e} />
        </>
      )}
      {info ? (
        <>
          {info.comparison && (
            <>
              <h4>Two estimates for this home</h4>
              <p>
                Neighbourhood v1 · {dateLabel(info.comparison.reference_as_of)} ·{" "}
                <strong>{million(info.comparison.reference_price)} M kr</strong>
                <br />
                {info.comparison.evidence ? "Independent blend" : "Listing specialist"} v2 ·{" "}
                {dateLabel(info.as_of)} ·{" "}
                <strong>{million(info.comparison.candidate_price)} M kr</strong>
              </p>
              <p>
                {info.comparison.evidence
                  ? "The trial blends the v1 estimate equally with a model that weighs earlier sales by location, timing and similarity. EVI uses the blend only with a matched address and reliable coordinates. The nearby sales you can browse use a separate, more recent snapshot."
                  : "The v2 specialist combines several models of the gap between asking and sale prices. Its performance varied by period, so v1 remains the main estimate."}
              </p>
              {pressure(r.input, info) && (
                <>
                  <h4>Bidding pressure</h4>
                  <p>
                    In past sales, a lower ask relative to the independent v1 value often meant a
                    larger rise over asking. Pressure is high when the ask is more than 15% below
                    that value, elevated at more than 5% below, moderate within 5% and lower above
                    that range.
                  </p>
                  <p>
                    This comparison covers inner Stockholm homes of 50–75 m² with at least two
                    rooms, above ground level, asking 6–9 M kr. It gives no odds of winning or count
                    of bidders.
                  </p>
                </>
              )}
              <p>
                The historical band and confidence grade refer only to v1. The trial has no
                calibrated interval.
              </p>
            </>
          )}
          <small>
            Neighbourhood v1 · {dateLabel(info.comparison?.reference_as_of ?? info.as_of)}
          </small>
          <Confidence info={info} />
          <h4>How to read the band</h4>
          <p>
            Its width adapts to the home. The model targets 80% coverage using historical errors and
            rounds the edges outward to 100,000 kr. Actual coverage can vary. This gives no
            guarantee for an individual sale.
          </p>
          <h4>How the budget check works</h4>
          <p>
            We compare your purchase ceiling with the selected estimate and the top of the{" "}
            {info.comparison && "v1 "}
            historical band before display rounding. The sale can still exceed either amount.
            Changing the ceiling leaves your estimate and test bid untouched.
          </p>
          <h4>How confidence works</h4>
          <p>
            Three models use earlier valuation errors to assess the risk of missing the sale price
            by more than 500,000 kr in either direction. A higher confidence label means a lower
            estimated risk. This experimental rating is separate from the band.
          </p>
          {info.limited_location && (
            <p>
              We withhold the rating when coordinates are missing or unreliable. Check the home’s
              location before relying on local comparisons.
            </p>
          )}
          {info.limited_budget && (
            <p>
              The recent sales sample has limited coverage above 9 M kr, so confidence cannot exceed
              medium.
            </p>
          )}
          {basis === "with_list_price" && info.low_ask && info.challenger_price != null && (
            <details className="specialist">
              <summary>
                {info.comparison ? "Earlier v1 low-ask comparison" : "Experimental comparison"}
              </summary>
              <p>
                A separate model for unusually low asks estimates{" "}
                <strong>{million(info.challenger_price, 1)} M kr</strong>. It estimates the premium
                over asking from similar earlier listings. Results varied across historical periods.
                This figure never sets your estimate or test bid.
              </p>
            </details>
          )}
        </>
      ) : (
        <>
          {edition.version && (
            <p>
              {basis} · {edition.notes}
            </p>
          )}
          <h4>What the band means</h4>
          <p>
            The model compares past sale prices with its predictions. The band uses the 35th and
            65th percentiles of those price ratios, rounded outward to 100,000 kr. It can pool price
            levels when there are too few sales in one group. This retrospective error band is not a
            calibrated prediction interval. It gives no probability for this home.
          </p>
          {e && (
            <p>
              {e.fallback
                ? "This report uses the app’s fallback factors from the independent model’s historical test."
                : "The model supplied the historical factors for this estimate."}
            </p>
          )}
        </>
      )}
      <h4>What the model sees</h4>
      <p>
        {info &&
          (basis === "with_list_price"
            ? "The estimate gives 75% weight to a neighbourhood model and 25% to the standard listing model. Both use a market index through May 2026. "
            : "The independent v1 estimate blends two models equally. One gives extra weight to homes matching the search profile. Both use the market index through October 2026. ")}
        Home size, layout, location and historical market context inform the valuation. Only the
        listing-aware estimate uses the asking price. The sales below are separate comparisons.
        Adjusting the filters or test bid never changes the estimate.
      </p>
      {info && defaults.length > 0 && (
        <p>Unspecified home details are left unknown in this model. Edit the home to add them.</p>
      )}
      {!info && edition.listings && defaults.length > 0 && (
        <p>
          For missing or unsupported fields, the valuation service uses {defaults.join(", ")}. These
          are assumptions. Edit home to supply the actual values.
        </p>
      )}
      <h4>How sales are chosen</h4>
      <p>
        {r.demo !== undefined
          ? "This example uses fictional homes, sales, map and estimates."
          : "The report selects up to 12 sales of the same property type within 20% of this home’s size. It favours recent sales, nearby homes and similar sizes, room counts and floors where known. It uses a 500 m radius when coordinates match, otherwise the same area and municipality. Points show approximate directions and distances."}
      </p>
    </>
  );
}
