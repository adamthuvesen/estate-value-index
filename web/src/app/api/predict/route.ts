import { listingKind } from "@/lib/booli-listing-parser";
import { findListing } from "@/lib/listings";
import { usesLocalRelease } from "@/lib/local-mode";
import { localHealth } from "@/lib/local-release";
import { NextRequest, NextResponse } from "next/server";
import {
  absoluteRange,
  PRICE_RANGE_STEP,
  estimateRange,
  estimateRangeFactorsFromArtifact,
  type EstimateRangeFactors,
} from "@/lib/estimate-range";
import { getListings, hasLocalListings } from "@/lib/listing-source";
import type { PredictionResult, ValuationInsights } from "@/lib/prediction-types";
import type { PredictionResponse } from "@/lib/generated/api-types";

const API_BASE_URL = process.env.PREDICTION_API_URL || "http://localhost:8000";
const API_TIMEOUT = 30000; // 30 seconds
const SAFE_UPSTREAM_STATUSES = new Set([400, 422, 429, 503]);

type JsonObject = Record<string, unknown>;

function isRecord(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function badRequest(message: string) {
  return NextResponse.json({ error: message }, { status: 400 });
}

/**
 * Turn the form body into the FastAPI request. FastAPI validates every field and
 * applies the defaults; here only form blanks become absent fields.
 */
async function toPredictionRequest(body: JsonObject, listingId: string): Promise<JsonObject> {
  const request: JsonObject = {};
  for (const [field, raw] of Object.entries(body)) {
    if (field === "listing_id" || field === "listing_url" || field === "address") continue;
    const value = typeof raw === "string" ? raw.trim() : raw;
    if (value === undefined || value === null || value === "") continue;
    request[field] = value;
  }
  // Only the verified loopback catalogue can supply a street. A manual title
  // or a stale id after a change of property must never become model evidence.
  if (
    process.env.EVI_MATCH_LISTINGS === "true" &&
    hasLocalListings() &&
    process.env.PREDICTION_API_URL === API_BASE_URL &&
    request.model === "no_list_price" &&
    request.latitude &&
    request.longitude
  ) {
    const kind = listingKind(body.listing_url, listingId);
    if (body.listing_url !== undefined && !kind) return request;
    const home = findListing(await getListings(), { id: listingId, kind });
    const keys = [
      "latitude",
      "longitude",
      "area",
      "municipality",
      "living_area",
      "rooms",
      "floor",
    ] as const;
    if (home && keys.every((key) => String(request[key] ?? "") === home.input[key])) {
      request.address = home.name;
    }
  }
  return request;
}

function validComparison(
  info: ValuationInsights,
  price: number,
  listed: boolean,
  located: boolean,
) {
  const c = info.comparison;
  if (info.recipe === "neighbourhood-v1") return c == null;
  if (info.recipe !== "neighbourhood-v2" || !c) return false;
  if (
    ![c.reference_price, c.candidate_price, c.independent_reference].every(
      (x) => Number.isFinite(x) && x > 0,
    ) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(c.reference_as_of) ||
    !Number.isFinite(Date.parse(c.reference_as_of)) ||
    !["candidate", "reference"].includes(c.primary) ||
    price !== (c.primary === "candidate" ? c.candidate_price : c.reference_price)
  )
    return false;
  const e = c.evidence;
  if (listed) return e === null && c.primary === "reference";
  return (
    !!e &&
    c.independent_reference === c.reference_price &&
    (c.primary === "reference" || (located && e.coordinates_used && e.address_used)) &&
    [e.coordinates_used, e.address_used].every((x) => typeof x === "boolean") &&
    [e.same_address_count, e.same_street_count].every((x) => Number.isInteger(x) && x >= 0) &&
    Number.isFinite(e.matched_count) &&
    e.matched_count >= 0 &&
    [e.mean_distance_m, e.mean_age_days].every((x) => x === null || (Number.isFinite(x) && x >= 0))
  );
}

function validatedInsights(prediction: PredictionResponse): ValuationInsights | null | undefined {
  const info = prediction.valuation_insights;
  if (info == null) return null;
  const {
    lower,
    upper,
    as_of,
    recipe,
    confidence,
    limited_budget,
    limited_location,
    low_ask,
    challenger_price,
  } = info;
  const listed =
    prediction.model_id === "with_list_price" &&
    prediction.requires_listing_price &&
    (prediction.input.listing_price ?? 0) > 0;
  const reference = info.comparison?.reference_price ?? prediction.predicted_price;
  const unlocated =
    limited_location || prediction.input.latitude == null || prediction.input.longitude == null;
  if (
    !validComparison(info, prediction.predicted_price, listed, !unlocated) ||
    !["high", "medium", "low", "unavailable"].includes(confidence) ||
    ![lower, upper, prediction.predicted_price].every(Number.isFinite) ||
    lower < 0 ||
    lower >= upper ||
    lower >= reference ||
    upper <= reference ||
    ![limited_location, limited_budget, low_ask].every((flag) => typeof flag === "boolean") ||
    !/^\d{4}-\d{2}-\d{2}$/.test(as_of) ||
    !Number.isFinite(Date.parse(as_of)) ||
    (low_ask && !listed) ||
    (challenger_price != null &&
      (!low_ask || !Number.isFinite(challenger_price) || challenger_price <= 0))
  )
    return undefined;
  return {
    recipe,
    comparison: info.comparison,
    lower,
    upper,
    as_of,
    low_ask,
    limited_budget,
    limited_location: unlocated,
    challenger_price,
    confidence: unlocated
      ? "unavailable"
      : limited_budget && confidence === "high"
        ? "medium"
        : confidence,
  };
}

function predictionRange(
  predictedPrice: number,
  info: ValuationInsights | null,
  factors?: EstimateRangeFactors,
) {
  // The new service returns absolute bounds. Keep older artifacts on their own historical factors.
  const range = info ? absoluteRange(predictedPrice, info) : estimateRange(predictedPrice, factors);
  return {
    rounded_predicted_price: range.center,
    price_range_min: Math.max(0, range.min),
    price_range_max: range.max,
    price_range_step: PRICE_RANGE_STEP,
  };
}

function rejectedFields(errorData: unknown): string[] {
  if (!isRecord(errorData) || !Array.isArray(errorData.detail)) return [];
  const fields = errorData.detail.flatMap((issue: unknown) => {
    if (!isRecord(issue) || !Array.isArray(issue.loc)) return [];
    const field = issue.loc[issue.loc.length - 1];
    return typeof field === "string" ? [field] : [];
  });
  return [...new Set(fields)];
}

function upstreamErrorMessage(status: number, errorData: unknown): string {
  if (status === 429) return "Prediction service rate limit exceeded.";
  if (status === 503) return "Prediction service unavailable.";
  if (status === 422) {
    const fields = rejectedFields(errorData);
    return fields.length
      ? `Check these fields: ${fields.join(", ")}.`
      : "Prediction request was rejected.";
  }
  if (status === 400) return "Prediction request was rejected.";
  return "Prediction service returned an unexpected error.";
}

// Lock to the Node runtime so localhost `fetch` to the FastAPI sidecar works.
export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return badRequest("Request body must be valid JSON");
    }
    if (!isRecord(body)) {
      return badRequest("Request body must be a JSON object");
    }
    const listingId =
      typeof body.listing_id === "string" && body.listing_id.trim()
        ? body.listing_id.trim()
        : "unknown";

    const local = usesLocalRelease();
    const meta = local ? await localHealth().catch(() => null) : null;
    if (local && (!meta || API_BASE_URL !== process.env.PREDICTION_API_URL))
      return NextResponse.json({ error: "Local model unavailable" }, { status: 503 });
    const response = await fetch(`${API_BASE_URL}/predict`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(await toPredictionRequest(body, listingId)),
      redirect: "error",
      signal: AbortSignal.timeout(API_TIMEOUT),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({ detail: "Unknown error" }));
      console.error("[PREDICT] API error:", { status: response.status });
      const status = SAFE_UPSTREAM_STATUSES.has(response.status) ? response.status : 502;
      return NextResponse.json(
        { error: upstreamErrorMessage(response.status, errorData) },
        { status },
      );
    }

    const prediction = (await response.json()) as PredictionResponse;
    if (
      meta &&
      (!Object.hasOwn(meta.models, prediction.model_id) ||
        prediction.valuation_insights?.recipe !== meta.valuation_recipe)
    )
      return NextResponse.json({ error: "Local model version mismatch" }, { status: 503 });
    const predictedPrice = Math.round(prediction.predicted_price);
    const insights = validatedInsights(prediction);
    if (insights === undefined)
      return NextResponse.json({ error: "Invalid valuation details." }, { status: 502 });
    const factors = insights
      ? undefined
      : (estimateRangeFactorsFromArtifact(prediction.estimate_range_factors) ?? undefined);

    return NextResponse.json({
      listing_id: listingId,
      predicted_price: predictedPrice,
      ...predictionRange(predictedPrice, insights, factors),
      valuation_insights: insights,
      estimate_range_factors: factors ?? null,
      model_used: prediction.model_used,
      model_id: prediction.model_id,
      model_type: prediction.model_type,
      requires_listing_price: prediction.requires_listing_price,
      status: prediction.status,
      input_data: prediction.input,
      ...(meta && {
        artifact: meta.models[prediction.model_id],
        component_sha256: meta.component_sha256,
      }),
      confidence: insights?.confidence ?? "unavailable",
      timestamp: new Date().toISOString(),
    } satisfies PredictionResult);
  } catch (error) {
    if (error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name)) {
      return NextResponse.json({ error: "Prediction request timed out" }, { status: 504 });
    }
    const errorMessage = error instanceof Error ? error.message : "Failed to generate prediction";

    if (errorMessage.includes("ECONNREFUSED") || errorMessage.includes("fetch failed")) {
      return NextResponse.json(
        { error: "Prediction service unavailable. Please ensure the FastAPI server is running." },
        { status: 503 },
      );
    }

    console.error("Prediction error:", errorMessage);
    return NextResponse.json({ error: "Failed to generate prediction" }, { status: 500 });
  }
}

export async function GET() {
  return NextResponse.json({
    message: "Property Price Prediction API",
    usage: "POST to this endpoint with property details to get price predictions",
    required_fields: ["living_area"],
    optional_fields: [
      "listing_price",
      "rooms",
      "monthly_fee",
      "days_on_market",
      "construction_year",
      "property_type",
      "municipality",
      "area",
      "model",
      "floor",
      "elevator",
      "balcony",
      "latitude",
      "longitude",
    ],
    allowed_models: ["auto", "no_list_price", "with_list_price"],
    note: "Feature engineering is handled by the prediction service; send raw property fields.",
    backend: "FastAPI",
    api_url: API_BASE_URL,
  });
}
