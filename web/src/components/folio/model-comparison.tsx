import { innerCity } from "@/lib/market";
import type { PredictionInput, ValuationInsights } from "@/lib/prediction-types";
import { askingPrice, million } from "./model";

export function pressure(input: PredictionInput, info: ValuationInsights) {
  const c = info.comparison;
  const ask = askingPrice(input);
  if (
    !c ||
    c.evidence ||
    info.limited_location ||
    !ask ||
    ask < 6e6 ||
    ask > 9e6 ||
    !(
      +input.living_area >= 50 &&
      +input.living_area <= 75 &&
      +input.rooms >= 2 &&
      +input.floor > 0
    ) ||
    !innerCity(input)
  )
    return null;
  const ratio = ask / c.independent_reference;
  if (ratio < 0.85) return "High";
  if (ratio < 0.95) return "Elevated";
  if (ratio <= 1.05) return "Moderate";
  return "Lower";
}

export function ModelComparison({
  input,
  info,
}: {
  input: PredictionInput;
  info: ValuationInsights;
}) {
  const c = info.comparison;
  if (!c) return null;
  const active = c.primary === "candidate";
  const evidence = c.evidence;
  const signal = pressure(input, info);
  const delta = c.candidate_price - c.reference_price;
  return (
    <div className="modelComparison" aria-label="Model comparison" role="group">
      <div>
        <span>{active ? "Independent blend · v2 trial" : "Neighbourhood v1"}</span>
        <span>
          {active ? "v1 reference" : evidence ? "v2 blend" : "v2 specialist"}{" "}
          <strong>{million(active ? c.reference_price : c.candidate_price, 2)} M kr</strong>
        </span>
      </div>
      {signal && (
        <p>
          <strong>{signal} bidding pressure</strong> · Independent v1 value{" "}
          {million(c.independent_reference, 2)} M kr. Based on the gap to asking, with no live bid
          data.
        </p>
      )}
      {evidence &&
        (active && evidence.matched_count >= 1 && evidence.mean_distance_m != null ? (
          <p>
            Model matches · {Math.round(evidence.mean_distance_m)} m away on average
            {evidence.same_address_count > 0 && (
              <>
                {" "}
                · {evidence.same_address_count} prior{" "}
                {evidence.same_address_count === 1 ? "sale" : "sales"} at this address
              </>
            )}
            .
          </p>
        ) : (
          !active && (
            <p>The blend is for comparison only without a verified address match and map point.</p>
          )
        ))}
      {!evidence && !signal && (
        <p>
          The specialist is for comparison only.{" "}
          {Math.abs(delta) >= 500000
            ? "The models differ by at least 500,000 kr. Check the nearby sales."
            : "The v1 estimate guides your budget check."}
        </p>
      )}
    </div>
  );
}
