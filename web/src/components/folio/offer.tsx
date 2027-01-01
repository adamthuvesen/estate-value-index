import { offerPlan, reviewGap } from "@/lib/buyer";
import { useReserve } from "./brf";
import { useWorkspace } from "./session";
import { askingPrice, kr, limits, million, step } from "./model";
import { Icon, jump } from "./ui";
import styles from "./brief.module.css";

export function Margin() {
  const { margin, setMargin } = useWorkspace();
  return (
    <label className={styles.margin}>
      <span>Target below independent value</span>
      <input
        type="range"
        min="0"
        max="15"
        step="1"
        value={margin}
        aria-label="Target discount"
        aria-valuetext={margin + "%"}
        onChange={(event) => setMargin(Number(event.target.value))}
      />
      <strong>{margin}%</strong>
    </label>
  );
}
export function Offer() {
  const { report, plan, margin, bid, setBid, anchor } = useWorkspace();
  const reserve = useReserve(report);
  const point = report.estimates.no_list_price?.point;
  if (!point || !report.estimates.no_list_price?.insights) return null;
  const listed = report.estimates.with_list_price?.point ?? null;
  const ask = askingPrice(report.input);
  const { limit, target } = offerPlan(point, plan.ceiling, margin, reserve ?? 0);
  const opening = Math.floor(Math.min(target, ask ?? target) / step) * step;
  const { lo, hi } = limits(report, anchor?.amount);
  const levels = [
    [ask ? "Opening scenario" : "First test", opening],
    ["Target", target],
    ["Walk-away limit", limit],
  ] as const;
  const checks = () => {
    const el = document.querySelector<HTMLDetailsElement>("#checks details");
    if (el) {
      el.open = true;
      el.querySelector("summary")?.focus({ preventScroll: true });
      jump("checks");
    }
  };
  return (
    <section className={styles.offer} aria-label="Offer plan">
      <div className={styles.offerHead}>
        <h2>Offer plan</h2>
        <button className="link" onClick={checks}>
          Check the BRF &amp; renovation costs <Icon name="arrow" />
        </button>
      </div>
      {reviewGap(point, listed) && listed != null && (
        <p className={styles.flag}>
          <strong>Check the gap.</strong> The independent estimate is {kr(point - listed)} above the
          listing-aware estimate. Check condition, floor and association finances before setting a
          limit.
        </p>
      )}
      <div className={styles.plan}>
        <div>
          <Margin />
          <p>
            {reserve == null
              ? "No renovation reserve entered."
              : kr(reserve) + " set aside for renovations."}{" "}
            {bid > limit ? (
              <strong>Test bid exceeds the limit by {kr(bid - limit)}.</strong>
            ) : (
              "Select a price to try it in the simulator."
            )}
          </p>
        </div>
        {levels.map(([label, price]) => (
          <button
            key={label}
            disabled={price < lo || price > hi}
            title={price < lo || price > hi ? "Outside the simulator range" : "Test " + kr(price)}
            aria-label={"Try " + label.toLowerCase() + " " + kr(price)}
            onClick={() => {
              setBid(price);
              jump("bids");
            }}
          >
            <span>{label}</span>
            <b>
              {price > 0 ? million(price, 3) + " M" : "No room"}{" "}
              {price >= lo && price <= hi && <Icon name="arrow" />}
            </b>
          </button>
        ))}
      </div>
      <details>
        <summary>How these scenarios work</summary>
        <p>
          The limit is the lower of the independent estimate and your {kr(plan.ceiling)} ceiling
          after the renovation reserve. The target applies your chosen discount to the estimate and
          stays within that limit. The first test rounds the lower of the target and any verified
          ask down to 25,000 kr. Figures above are rounded to thousands. Prices outside the
          simulator range are disabled.
        </p>
        <p>
          The discount starts at 3% as an editable assumption shared with the brief. Check the
          home’s condition and your financing before making an offer. These scenarios imply no
          chance of acceptance.
        </p>
      </details>
    </section>
  );
}
