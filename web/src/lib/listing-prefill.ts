import type { ListingPrefillResponse, PredictionInput } from "@/lib/prediction-types";

function normalizeRooms(value: number | null | undefined): string | null {
  if (value == null || Number.isNaN(value)) {
    return null;
  }
  if (value < 1) {
    return "1";
  }
  if (value >= 5) {
    return "5";
  }
  return String(Math.round(value));
}

const text = (value: number | boolean | null | undefined): string =>
  value == null ? "" : String(value);

const wholeNumber = (value: number | null | undefined): string =>
  value == null ? "" : String(Math.round(value));

/**
 * Fill the form from an imported listing. A field the listing doesn't know
 * becomes blank: keeping the previous home's value would skew the estimate.
 * The three dropdowns have no blank option, so they keep their selection.
 */
export function applyListing(
  form: PredictionInput,
  listing: ListingPrefillResponse,
): PredictionInput {
  return {
    model: form.model,
    listing_id: listing.listing_id ?? "",
    listing_price: wholeNumber(listing.listing_price),
    living_area: text(listing.living_area),
    rooms: normalizeRooms(listing.rooms) ?? form.rooms,
    monthly_fee: wholeNumber(listing.monthly_fee),
    days_on_market: wholeNumber(listing.days_on_market),
    construction_year: wholeNumber(listing.construction_year),
    property_type: listing.property_type ?? form.property_type,
    area: listing.area ?? form.area,
    floor: text(listing.floor),
    elevator: text(listing.elevator),
    balcony: text(listing.balcony),
    latitude: text(listing.latitude),
    longitude: text(listing.longitude),
  };
}
