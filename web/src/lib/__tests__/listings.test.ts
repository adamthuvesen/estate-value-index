import { buildingLocations } from "../listing-source";
import { initialQuery, listingPage, parseListing, searchDefaults, isCriteria } from "../listings";

const fixture = {
  type: "Lägenhet",
  city: "Stockholm",
  neighborhood: "Östermalm",
  address: "Testvägen 1",
  kind: "annons",
  id: "101",
  url: "https://www.booli.se/annons/101",
  status: "Till salu",
  areaMinM2: 60,
  areaMaxM2: 60,
  roomsMin: 2,
  roomsMax: 2,
  priceMinSek: 7000000,
  priceMaxSek: 7000000,
  floor: 3,
  amenities: ["Balkong"],
  description: "not returned",
};
const read = (changes: Record<string, unknown> = {}) =>
  parseListing({ ...fixture, ...changes }, "2026-01-01", new Map())!;
test("limits the snapshot to single apartments and returns only structured fields", () => {
  expect(read()).not.toHaveProperty("description");
  expect(read({ kind: "project" })).toBeNull();
  expect(read({ roomsMax: 4 })).toBeNull();
  expect(read({ url: "https://example.org/annons/101" })).toBeNull();
  expect(read({ id: "102" })).toBeNull();
  expect(read({ buildYear: 1690 }).input.construction_year).toBe("");
  expect(read().input).toMatchObject({
    listing_price: "7000000",
    elevator: "",
    balcony: "true",
    latitude: "",
    longitude: "",
  });
});
test("does not turn a bid, a range, zero or absent price into an asking price", () => {
  const bid = read({ status: "Budgivning pågår" });
  expect(bid.stage).toBe("Bidding");
  expect(bid.displayedPrice).toBe(7000000);
  for (const home of [
    bid,
    read({ priceMaxSek: 7500000 }),
    read({ priceMinSek: 0, priceMaxSek: 0 }),
    read({ priceMinSek: null, priceMaxSek: null }),
  ]) {
    expect(home.input.listing_price).toBe("");
    expect(listingPage([home], initialQuery).total).toBe(0);
    expect(listingPage([home], { ...initialQuery, scope: "unpriced" }).total).toBe(1);
  }
});
test("matches the buyer criteria, sorts missing prices last and keeps group counts across filters", () => {
  const rows = [
    read({ floor: 0 }),
    read({ neighborhood: "Bromma" }),
    read({ priceMaxSek: null }),
    read({ priceMaxSek: 9200000, priceMinSek: 9200000 }),
    read(),
  ];
  expect(listingPage(rows, initialQuery).items).toEqual([rows[4]]);
  const page = listingPage(rows, {
    ...initialQuery,
    scope: "all",
    search: "testvagen 1 ostermalm",
    order: "price",
    balcony: true,
  });
  expect(page).toMatchObject({ total: 4, count: 5, unpriced: 1, matches: 1 });
  expect(page.items.at(-1)).toEqual(rows[2]);
  expect(listingPage(rows, { ...initialQuery, lift: true }).total).toBe(0);
  expect(
    listingPage([...rows, ...rows, ...rows], { ...initialQuery, scope: "all", page: 90 }),
  ).toMatchObject({ page: 2, pages: 2, total: 15 });
});
test("only matches unambiguous earlier sales at that building in Stockholm", () => {
  const point = {
    municipality: "Stockholm",
    address: " TESTVÄGEN   1 ",
    sold_date: "2026-05-01",
    latitude: 59.3,
    longitude: 18.1,
  };
  const match = (...more: Partial<typeof point>[]) =>
    buildingLocations(
      [point, ...more.map((row) => ({ ...point, ...row }))]
        .map((r) => JSON.stringify(r))
        .join("\n"),
      new Set(["testvägen 1"]),
    );
  const accepted = match(
    { latitude: 59.3004 },
    { sold_date: "2026-06-01", latitude: 59.6 },
    { municipality: "Solna", latitude: 59.6 },
  );
  const listing = parseListing(fixture, "2026-01-01", accepted)!;
  expect(listing.buildingMatch).toBe(true);
  expect(+listing.input.latitude).toBeCloseTo(59.3002, 5);
  expect(match({ latitude: 59.303 }).size).toBe(0);
  expect(match({ longitude: 18.2 }).size).toBe(0);
});
test("a custom budget never treats an unknown ask or fee as zero", () => {
  const fees = { feeMinSekMonth: 3500, feeMaxSekMonth: 3500 };
  const priced = read(fees),
    unpriced = read({ ...fees, priceMinSek: null, priceMaxSek: null });
  const homes = [priced, unpriced, read()];
  const criteria = { ...searchDefaults, fee: 3500 };
  expect(listingPage(homes, { ...initialQuery, criteria }).items).toEqual([priced]);
  expect(
    listingPage(homes, {
      ...initialQuery,
      criteria: { ...criteria, unpriced: true, maxPrice: 6.5 },
    }).items,
  ).toEqual([unpriced]);
  expect(
    listingPage(homes, { ...initialQuery, criteria: { ...criteria, rooms: 3 } }).items,
  ).toHaveLength(0);
  expect(listingPage(homes, initialQuery).total).toBe(2);
});
test("rejects malformed or inverted ranges", () => {
  expect(isCriteria(searchDefaults)).toBe(true);
  for (const invalid of [
    { maxPrice: 4 },
    { minSize: 90 },
    { fee: -1 },
    { unpriced: "yes" },
    { rooms: 0 },
    { minPrice: NaN },
  ]) {
    expect(isCriteria({ ...searchDefaults, ...invalid })).toBe(false);
  }
});
test("district and neighbourhood filters use the mapped building without changing valuation inputs", () => {
  const home = read({ neighborhood: "Vasastan" });
  home.input.latitude = String(59.355 - 546 / 39200);
  home.input.longitude = String(18.02 + 226 / 20000);
  const ambiguous = read({ neighborhood: "Vasastan" });
  const filter = (area: string) => listingPage([home, ambiguous], { ...initialQuery, area });
  expect(filter("Vasastan").total).toBe(2);
  expect(filter("Vasastan · Birkastan").items).toEqual([home]);
  expect(filter("Vasastan · Odenplan").total).toBe(0);
  expect(home.input.area).toBe("Vasastan");
});
