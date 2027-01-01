import { examples } from "../examples";
import {
  askingPrice,
  firstBid,
  limits,
  median,
  predictionBody,
  roundBid,
  valueHome,
} from "../model";

const { input } = examples[0];
const independent = {
  model_id: "no_list_price",
  requires_listing_price: false,
  input_data: { listing_price: null },
  price_range_min: 7000000,
  price_range_max: 7700000,
  rounded_predicted_price: 7300000,
};
afterEach(() => jest.restoreAllMocks());

test("an independent request always omits the asking price", () => {
  expect(predictionBody(input, "no_list_price")).not.toHaveProperty("listing_price");
  expect(predictionBody(input, "with_list_price")).toHaveProperty(
    "listing_price",
    input.listing_price,
  );
  for (const listing_price of ["", "0", " "]) {
    const home = { ...input, listing_price };
    expect(askingPrice(home)).toBeNull();
    expect(() => predictionBody(home, "with_list_price")).toThrow();
  }
});
test("with no ask, score only the independent model and keep real service failures separate", async () => {
  const fetcher = jest
    .spyOn(global, "fetch")
    .mockImplementation(async (path) =>
      path === "/api/predict" ? Response.json(independent) : new Response(null, { status: 503 }),
    );
  const r = await valueHome("Home", { ...input, listing_price: "" }, new AbortController().signal);
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(Object.keys(r.estimates)).toEqual(["no_list_price"]);
  expect(r.comparisons).toBeNull();
  expect(firstBid(r)).toBe(independent.price_range_min);
});
test("rejects a mismatched model response while retaining valid independent results", async () => {
  jest
    .spyOn(global, "fetch")
    .mockImplementation(async (path) =>
      Response.json(path === "/api/predict" ? independent : { kind: "area", sales: [] }),
    );
  const r = await valueHome("Home", input, new AbortController().signal);
  expect(r.errors.with_list_price).toMatch(/verify/);
  expect(r.estimates.with_list_price).toBeUndefined();
  expect(r.estimates.no_list_price?.fallback).toBe(true);
  expect(r.comparisons?.sales).toEqual([]);
});
test("the starting bid follows the home and its own sales, without changing its estimate", () => {
  const r = examples[0],
    e = r.estimates.no_list_price;
  expect(firstBid(r)).toBe(Number(input.listing_price));
  expect(firstBid({ ...r, input: { ...input, listing_price: "7987000" } })).toBe(7987000);
  const noAsk = { ...r, input: { ...input, listing_price: "" } };
  const local = median(r.comparisons?.sales ?? []);
  expect(firstBid(noAsk)).toBe(roundBid(Number(local) * Number(input.living_area)));
  expect(r.estimates.no_list_price).toBe(e);
  const { lo, hi } = limits({ ...noAsk, estimates: {}, comparisons: null });
  expect(Number.isFinite(lo) && Number.isFinite(hi) && lo < hi).toBe(true);
});
