import type { Listing } from "@/lib/listings";
import type { Comparisons, Sale } from "@/lib/comparables";
import type { EstimateRange } from "@/lib/estimate-range";
import { formatNumber } from "@/lib/format";
import type { PredictionInput, PredictionResult, ValuationInsights } from "@/lib/prediction-types";

export type Basis = Exclude<PredictionInput["model"], "auto">;
export type Estimate = EstimateRange & {
  fallback: boolean;
  point?: number;
  insights?: ValuationInsights;
};
export interface Report {
  key: string;
  name: string;
  input: PredictionInput;
  demo?: number;
  listing?: Listing;
  estimates: Partial<Record<Basis, Estimate>>;
  errors: Partial<Record<Basis, string>>;
  comparisons: Comparisons | null;
}
export const kr = (n: number) => formatNumber(n) + " kr";
export const signed = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "") + kr(Math.abs(n));
export const million = (n: number, d = 2) => (Math.round(n / 10 ** (6 - d)) / 10 ** d).toFixed(d);
export const band = (e: EstimateRange) => million(e.min, 1) + "–" + million(e.max, 1) + " M";
export const step = 25000;
export const roundBid = (n: number) => Math.round(n / step) * step;
export function askingPrice(input: PredictionInput) {
  const raw = input.listing_price.trim();
  return raw && Number.isFinite(+raw) && +raw > 0 ? +raw : null;
}
export const dateLabel = (date: string) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(date));
export function median(sales: Sale[]) {
  if (!sales.length) return null;
  const sorted = sales.map((s) => s.pricePerSqm).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid] + sorted[mid - 1]) / 2;
}
export function limits(r: Report, extra?: number) {
  const size = +r.input.living_area;
  const ask = askingPrice(r.input);
  const estimates = Object.values(r.estimates);
  const samples = (r.comparisons?.sales ?? []).map((s) => s.pricePerSqm * size);
  const prices = [
    ...samples,
    ...(extra ? [extra] : []),
    ...estimates.flatMap((e) => [e.min, e.max]),
    ...(ask ? [ask] : []),
  ].filter((n) => n > 0);
  if (!prices.length) prices.push(6e6, 9e6);
  const low = Math.min(...prices),
    high = Math.max(...prices);
  const inc = high < 3e6 ? 100000 : 500000;
  const lo = Math.max(step, Math.floor((low - 200000) / inc) * inc);
  const hi = Math.max(
    high >= 6e6 && low <= 9e6 ? 9500000 : 0,
    Math.ceil((high + 500000) / inc) * inc,
  );
  return { lo, hi, at: (price: number) => (100 * (price - lo)) / (hi - lo) + "%" };
}
export function preferredBasis(r: Report): Basis {
  const listed = r.estimates.with_list_price;
  if (listed && askingPrice(r.input) && (listed.insights || !r.estimates.no_list_price))
    return "with_list_price";
  return "no_list_price";
}
export function firstBid(r: Report) {
  const ask = askingPrice(r.input);
  if (ask !== null) return Math.max(step, Math.round(ask));
  const local = median(r.comparisons?.sales ?? []);
  return Math.max(
    step,
    roundBid(local ? local * +r.input.living_area : (r.estimates.no_list_price?.min ?? 6e6)),
  );
}
export function predictionBody(input: PredictionInput, basis: Basis) {
  const { listing_price, ...home } = input;
  if (basis === "no_list_price") return { ...home, model: basis };
  if (!askingPrice(input)) throw new Error("An asking price is required.");
  return { ...home, listing_price, model: basis };
}
export function readEstimate(data: PredictionResult): Estimate {
  const { price_range_min: min, price_range_max: max, rounded_predicted_price: center } = data;
  if (![min, max, center].every(Number.isFinite) || min < 0 || max <= min || center <= 0)
    throw new Error("Invalid valuation received.");
  const insights = data.valuation_insights ?? undefined;
  return {
    min,
    max,
    center,
    point: data.predicted_price,
    insights,
    fallback: !insights && !data.estimate_range_factors,
  };
}
export async function valueHome(
  name: string,
  input: PredictionInput,
  signal: AbortSignal,
): Promise<Report> {
  const report: Report = {
    name,
    input,
    key: JSON.stringify([name, input]),
    estimates: {},
    errors: {},
    comparisons: null,
  };
  const post = (path: string, data: unknown) =>
    fetch("/api/" + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
      signal,
    });
  const score = async (basis: Basis) => {
    try {
      report.estimates[basis] = await scoreHome(input, basis, signal);
    } catch (error) {
      report.errors[basis] = error instanceof Error ? error.message : "Estimate unavailable.";
    }
  };
  const { area, municipality, listing_id, property_type, living_area, latitude, longitude } = input;
  const comparisons = post("comparables", {
    area,
    municipality,
    listing_id,
    listing_url: input.listing_url,
    property_type,
    living_area,
    rooms: input.rooms,
    floor: input.floor,
    latitude,
    longitude,
  })
    .then(async (res) => {
      if (res.ok) report.comparisons = await res.json();
    })
    .catch(() => {
      report.comparisons = null;
    });
  await Promise.all([
    score("no_list_price"),
    askingPrice(input) ? score("with_list_price") : null,
    comparisons,
  ]);
  return report;
}
export async function scoreHome(
  input: PredictionInput,
  basis: Basis,
  signal: AbortSignal,
): Promise<Estimate> {
  const res = await fetch("/api/predict", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal,
    body: JSON.stringify(predictionBody(input, basis)),
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.error || "Estimate unavailable.");
  const usesAsk = basis === "with_list_price";
  if (
    data.model_id !== basis ||
    data.requires_listing_price !== usesAsk ||
    (usesAsk
      ? data.input_data?.listing_price !== askingPrice(input)
      : data.input_data?.listing_price != null)
  )
    throw Error("Could not verify which inputs the model used.");
  return readEstimate(data);
}

export async function fetchListings<T>(payload: unknown, signal: AbortSignal): Promise<T> {
  const res = await fetch("/api/listings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal,
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw Error("Listing snapshot unavailable.");
  return res.json();
}
export const listingKey = (home: Listing) => "listing:" + home.url;
export const listingInput = (home: Listing) => ({ ...home.input, listing_url: home.url });
export async function reportFor(home: Listing, signal: AbortSignal): Promise<Report> {
  return {
    ...(await valueHome(home.name, listingInput(home), signal)),
    key: listingKey(home),
    listing: home,
  };
}
