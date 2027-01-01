import { POST } from "@/app/api/comparables/route";
import { findComparables, parseSubject, type Subject } from "../comparables";
import type { ValueProperty } from "../value-finder-types";

const getValueAnalysisData = jest.fn();
jest.mock("@/lib/value-analysis-cache", () => ({
  getValueAnalysisData: () => getValueAnalysisData(),
}));

const home: Subject = {
  listing_id: "subject",
  area: "Östermalm",
  municipality: "Stockholm",
  property_type: "Lägenhet",
  living_area: 60,
  latitude: 59.33,
  longitude: 18.08,
};
function property(changes: Partial<ValueProperty> = {}): ValueProperty {
  return {
    ...home,
    listing_id: "other",
    address: "Test 1",
    area: "ostermalm",
    latitude: 59.331,
    rooms: 2,
    floor: 3,
    sold_date: "2025-01-01",
    sold_price: 7500000,
    ...changes,
  } as ValueProperty;
}
const today = "2025-03-01";
test("validates the location pair, area, type and positive size", () => {
  for (const bad of [
    { latitude: null },
    { longitude: "" },
    { latitude: 91 },
    { living_area: 0 },
    { area: " " },
    { property_type: null },
  ]) {
    expect(parseSubject({ ...home, ...bad })).toBeNull();
  }
  expect(parseSubject({ ...home, latitude: "", longitude: "", living_area: "60" })).toEqual({
    ...home,
    latitude: null,
    longitude: null,
  });
});
test("uses relative offsets and excludes the home, future sales and mismatched homes", () => {
  const results = findComparables(
    home,
    [
      property(),
      property({ listing_id: home.listing_id }),
      property({ property_type: "Villa" }),
      property({ living_area: 73 }),
      property({ sold_date: "2026-01-01" }),
      property({ sold_date: "2025-02-30" }),
      property({ latitude: 59.38 }),
      property({ sold_price: 0 }),
    ],
    today,
  );
  expect(results).toEqual({
    kind: "distance",
    sales: [
      {
        id: 0,
        name: "Sale 01",
        size: 60,
        rooms: 2,
        floor: 3,
        sold: 7500000,
        pricePerSqm: 125000,
        metres: 111,
        angle: -90,
        date: "2025-01-01",
      },
    ],
  });
});
test("area fallback uses the municipality and normalized area without inventing distances", () => {
  const sales = [
    property({ latitude: 59.38 }),
    property({ latitude: null, municipality: "Solna" }),
    property({ area: "Vasastan", latitude: null }),
  ];
  for (const subject of [home, { ...home, latitude: null, longitude: null }]) {
    const result = findComparables(subject, sales, today);
    expect(result.kind).toBe("area");
    expect(result.sales).toHaveLength(1);
    expect(result.sales[0]).toMatchObject({ metres: null, angle: null });
  }
});
test("preserves ground floor and half rooms without converting missing facts to zero", () => {
  expect(parseSubject({ ...home, rooms: "2.5", floor: "0" })).toEqual({
    ...home,
    rooms: 2.5,
    floor: 0,
  });
  expect(parseSubject({ ...home, rooms: "  ", floor: "" })).toEqual(home);
  expect(parseSubject({ ...home, rooms: -1, floor: false })).toEqual(home);
});

test("ranks the whole pool by similarity before taking twelve, independent of price", () => {
  const rows = Array.from({ length: 12 }, (_, i) =>
    property({
      listing_id: String(i),
      latitude: 59.334,
      living_area: 70,
      sold_date: "2025-02-" + String(i + 1).padStart(2, "0"),
    }),
  );
  for (const sold_price of [4100000, 11500000]) {
    const { sales } = findComparables(home, [...rows, property({ sold_price })], today);
    expect(sales).toHaveLength(12);
    expect(sales[0]).toMatchObject({ date: "2025-01-01", sold: sold_price, id: 0 });
    expect(sales[1].date).toBe("2025-02-12");
    expect(sales.at(-1)?.date).toBe("2025-02-02");
  }
});

test("a recent similar home can outrank the nearest, but distance breaks otherwise equal matches", () => {
  const { sales } = findComparables(
    home,
    [
      property({ latitude: home.latitude, sold_date: "2024-01-01" }),
      property({ latitude: 59.332 }),
      property(),
    ],
    today,
  );
  expect(sales.map((s) => s.metres)).toEqual([111, 222, 0]);
});

test("area fallback uses size, optional room and floor matches without inventing distance", () => {
  const subject = { ...home, latitude: null, longitude: null, rooms: 2, floor: 0 };
  const rows = [
    property({ floor: 0, living_area: 71 }),
    property({ floor: 0, rooms: 3 }),
    property({ floor: null, rooms: null }),
    property({ floor: 1 }),
    property({ floor: 0 }),
  ];
  const { sales } = findComparables(subject, rows, today);
  expect(sales.map((s) => [s.size, s.floor, s.rooms])).toEqual([
    [60, 0, 2],
    [60, 1, 2],
    [60, null, null],
    [60, 0, 3],
    [71, 0, 2],
  ]);
  expect(sales.every((s) => s.metres === null)).toBe(true);
});

test("without distance matches, use the same neighbourhood first, then its district", () => {
  const subject = { ...home, area: "Vasastan Birkastan", latitude: null, longitude: null };
  const sibling = property({ area: "Odenplan", latitude: null, longitude: null });
  const local = property({
    area: "Birkastan",
    latitude: null,
    longitude: null,
    sold_price: 6700000,
  });
  expect(findComparables(subject, [sibling, local], today).sales.map((s) => s.sold)).toEqual([
    6700000,
  ]);
  expect(findComparables(subject, [sibling], today).sales.map((s) => s.sold)).toEqual([
    sibling.sold_price,
  ]);
});

test("the API ranks by supplied details and only returns anonymous, relative sale locations", async () => {
  const request = (floor: string) =>
    new Request("http://localhost/api/comparables", {
      method: "POST",
      body: JSON.stringify({ ...home, rooms: "2", floor }),
    });
  const properties = [
    property({ listing_id: "one", floor: 3 }),
    property({ listing_id: "two", floor: 0 }),
  ];
  for (const floor of ["0", "3"]) {
    getValueAnalysisData.mockResolvedValueOnce({ properties });
    const res = await POST(request(floor));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const { sales } = await res.json();
    expect(sales[0]).toMatchObject({ name: "Sale 01", floor: +floor, metres: 111 });
    for (const sale of sales) {
      for (const key of ["address", "listing_id", "latitude", "longitude", "cost"])
        expect(sale).not.toHaveProperty(key);
    }
  }
});

test("excludes the selected listing and unknown identities, keeps a different namespace", () => {
  const subject = parseSubject({
    ...home,
    listing_url: "https://www.booli.se/bostad/42",
    listing_id: "42",
  })!;
  const rows = [
    property({ listing_id: "42", url: "https://www.booli.se/annons/42", sold_price: 7300000 }),
    property({ listing_id: "42", url: "https://www.booli.se/bostad/42" }),
    property({ listing_id: "42" }),
  ];
  expect(findComparables(subject, rows, today).sales.map((s) => s.sold)).toEqual([7300000]);
});
