import { analyse, filtersFor, innerCity, marketUrl, middle, type MarketRow } from "../market";

const sale = (changes: Partial<MarketRow> = {}): MarketRow => ({
  area: "Södermalm",
  municipality: "Stockholm",
  property_type: "Lägenhet",
  sold_price: 7_200_000,
  listing_price: 6_000_000,
  sold_date: "2025-12-08",
  living_area: 60,
  rooms: 2,
  floor: 1,
  monthly_fee: 3450,
  construction_year: 1950,
  elevator: null,
  balcony: null,
  ...changes,
});
const today = "2026-01-01";
const buyer = filtersFor({});
test("matches the inner sample for display names and ASCII slugs", () => {
  expect(innerCity(sale({ area: "ostermalm" }))).toBe(true);
  expect(innerCity(sale({ area: "Stockholm Södermalm" }))).toBe(true);
  expect(innerCity(sale({ municipality: "Solna" }))).toBe(false);
  expect(innerCity(sale({ area: "Bromma" }))).toBe(false);
});
test("applies the buyer profile without quietly restricting sale prices", () => {
  const rows = [
    sale(),
    sale({ sold_price: 10_000_000 }),
    sale({ floor: 0 }),
    sale({ floor: null }),
    sale({ rooms: 1.5 }),
    sale({ living_area: 49 }),
    sale({ living_area: 76 }),
    sale({ area: "Bromma" }),
    sale({ property_type: "Villa" }),
  ];
  const sample = analyse(rows, "market", buyer, today)!;
  expect(sample.overall).toMatchObject({ count: 2, budget: 1, price: 8_600_000 });
  expect(analyse(rows, "sales", { ...buyer, profile: "budget" }, today)?.overall?.count).toBe(1);
  expect(
    analyse(rows, "sales", { ...buyer, profile: "all", inner: false }, today)?.overall?.count,
  ).toBe(8);
});
test("uses the last snapshot month, rejects future dates and keeps sparse months as gaps", () => {
  const sample = analyse(
    [
      sale(),
      sale({ sold_date: "2025-01-01" }),
      sale({ sold_date: "2024-12-31" }),
      sale({ sold_date: "2026-02-01" }),
    ],
    "market",
    buyer,
    today,
  )!;
  expect(sample.months[0]).toBe("2025-01");
  expect(sample.overall?.count).toBe(2);
  expect(sample.overall?.trend.at(-1)).toEqual({
    month: "2025-12",
    count: 1,
    price: null,
    unit: null,
  });
  expect(analyse([], "market", buyer, today)).toBeNull();
});
test("missing asks stay out of premium and bidding denominators", () => {
  const sample = analyse(
    [
      sale(),
      sale({ listing_price: null }),
      sale({ listing_price: 0 }),
      sale({ listing_price: 7_200_000 }),
    ],
    "area",
    { ...buyer, area: "Södermalm" },
    today,
  )!;
  expect(sample.overall?.asks).toBe(2);
  expect(sample.above).toBe(1);
  expect(sample.equal).toBe(1);
  expect(sample.overall?.premium).toBeCloseTo(10);
  expect(sample.overall?.trend.at(-1)?.unit).toBe(120000);
  expect(middle([null, 3, 4, undefined])).toBe(3.5);
  expect(middle([])).toBeNull();
});
test("shows one ordered page of anonymised sale details and no original identifiers", () => {
  const rows = Array.from({ length: 17 }, (_, i) => ({
    ...sale({ sold_price: 7e6 + i }),
    listing_id: String(i),
    latitude: 59.3,
    address: "Private",
    url: "excluded",
  }));
  const sample = analyse(rows, "sales", { ...buyer, order: "price", page: 9 }, today)!;
  expect(sample.sales.map((r) => r.price)).toEqual([7000015, 7000016]);
  expect(sample.filters.page).toBe(2);
  expect(JSON.stringify(sample)).not.toMatch(/listing_id|latitude|address|excluded/);
});
test("area links retain scope and period and clear page-specific state", () => {
  const options = filtersFor({
    region: "all",
    months: "24",
    order: "price",
    area: "Test",
    page: "2",
    profile: "budget",
  });
  expect(marketUrl("/areas", options)).toBe("/areas?region=all&profile=budget&months=24");
  expect(filtersFor({ profile: "bad", months: "999", page: "-3" })).toEqual(buyer);
});
