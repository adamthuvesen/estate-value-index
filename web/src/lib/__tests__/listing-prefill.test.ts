import { applyListing } from "../listing-prefill";
import type { ListingPrefillResponse, PredictionInput } from "../prediction-types";

const sample: PredictionInput = {
  listing_id: "sample",
  listing_price: "3495000",
  living_area: "41",
  rooms: "2",
  monthly_fee: "2592",
  days_on_market: "13",
  construction_year: "1949",
  property_type: "Lägenhet",
  area: "Södermalm",
  municipality: "Stockholm",
  model: "auto",
  floor: "2",
  elevator: "true",
  balcony: "true",
  latitude: "59.31",
  longitude: "18.07",
};

const listing: ListingPrefillResponse = {
  listing_id: "123",
  listing_price: 5_187_511.4,
  living_area: 55.5,
  rooms: 7,
  monthly_fee: 2754,
  days_on_market: 44,
  construction_year: 1990,
  property_type: "Villa",
  area: "Solna",
  municipality: "Solna",
  floor: 1,
  elevator: false,
  balcony: false,
  latitude: 59.36,
  longitude: 18.01,
};

describe("applyListing", () => {
  it("fills the form from the listing and keeps the chosen model", () => {
    expect(applyListing(sample, listing)).toEqual({
      listing_id: "123",
      listing_price: "5187511",
      living_area: "55.5",
      rooms: "7",
      monthly_fee: "2754",
      days_on_market: "44",
      construction_year: "1990",
      property_type: "Villa",
      area: "Solna",
      municipality: "Solna",
      model: "auto",
      floor: "1",
      elevator: "false",
      balcony: "false",
      latitude: "59.36",
      longitude: "18.01",
    });
  });

  it("preserves half rooms and clears nonpositive counts", () => {
    expect(applyListing(sample, { ...listing, rooms: 2.5 }).rooms).toBe("2.5");
    expect(applyListing(sample, { ...listing, rooms: 0 }).rooms).toBe("");
  });

  it("blanks what the listing does not know instead of keeping another home's values", () => {
    const unknown = applyListing(sample, {
      ...listing,
      listing_price: null,
      living_area: null,
      rooms: null,
      municipality: null,
      area: null,
      monthly_fee: null,
      days_on_market: null,
      construction_year: null,
      floor: null,
      elevator: null,
      balcony: null,
      latitude: null,
      longitude: null,
    });
    expect(unknown).toMatchObject({
      listing_price: "",
      living_area: "",
      rooms: "",
      municipality: "",
      area: "",
      monthly_fee: "",
      days_on_market: "",
      construction_year: "",
      floor: "",
      elevator: "",
      balcony: "",
      latitude: "",
      longitude: "",
    });
  });
});
