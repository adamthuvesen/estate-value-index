import type { EstimateRangeFactors } from "./estimate-range";
import type { PredictionRequest, PredictionResponse } from "./generated/api-types";

// Forms keep blanks distinct from zero. Only the local catalogue owns identity and address lookup.
type Fields = Omit<PredictionRequest, "address" | "model">;
export type PredictionInput = Record<keyof Fields, string> & {
  model: NonNullable<PredictionRequest["model"]>;
  listing_url?: string;
  listing_id: string;
};

/** The request FastAPI scored, after its validation and defaults. */
export type PredictionPayload = PredictionRequest;

export type ValuationInsights = NonNullable<PredictionResponse["valuation_insights"]>;

export interface PredictionResult extends Omit<
  PredictionResponse,
  "input" | "estimate_range_factors"
> {
  listing_id: string;
  rounded_predicted_price: number;
  price_range_min: number;
  price_range_max: number;
  price_range_step: number;
  /** Per-bucket window factors for this prediction; null when the model artifact predates them. */
  estimate_range_factors: EstimateRangeFactors | null;
  input_data: PredictionPayload;
  confidence: string;
  timestamp: string;
}

export type ListingPrefillResponse = {
  [K in keyof Fields]?: Fields[K] | null;
} & {
  address?: string | null;
  listing_id?: string;
  source_url?: string;
  error?: string;
};

export interface SampleListing {
  name: string;
  data: PredictionInput;
}
