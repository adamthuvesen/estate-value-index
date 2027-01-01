import { geoJson, inspectPoint, lonLat, project, zones, type Point } from "../vasastan";
import { summarise, reviewSales } from "../geography/review";
import { locate as classify } from "../geography";
import { filtersFor, type MarketRow } from "../market";

function home(xy: Point, area = "Vasastan") {
  const [longitude, latitude] = lonLat(xy);
  return { area, longitude, latitude, municipality: "Stockholm" };
}
test("every map label is inside its own polygon and the export is closed and counterclockwise", () => {
  const file = geoJson();
  expect(file.features).toHaveLength(9);
  for (const [i, z] of zones.entries()) {
    expect(classify(home(z.label))).toMatchObject({ id: z.id, source: "point" });
    const ring = file.features[i].geometry.coordinates[0];
    expect(ring[0]).toEqual(ring.at(-1));
    let sum = 0;
    for (let n = 1; n < ring.length; n++) {
      const [x, y] = ring[n - 1],
        [a, b] = ring[n];
      sum += x * b - y * a;
      expect(inspectPoint(project(x, y)).edge).toBe(true);
    }
    expect(sum).toBeGreaterThan(0);
  }
});
test("shared sides meet in opposite directions and leave a single unbroken perimeter", () => {
  const sides = new Map<string, string>();
  for (const { ring } of zones) {
    ring.forEach((v, i) => {
      const a = v.join(),
        b = ring[(i + 1) % ring.length].join();
      expect(a).not.toBe(b);
      if (!sides.delete(b + "-" + a)) {
        expect(sides.has(a + "-" + b)).toBe(false);
        sides.set(a + "-" + b, b);
      }
    });
  }
  const coast = new Map(Array.from(sides, ([side, end]) => [side.split("-")[0], end]));
  expect(coast.size).toBe(sides.size);
  const first = Array.from(coast.keys())[0];
  let next = first;
  do {
    expect(coast.has(next)).toBe(true);
    const end = coast.get(next)!;
    coast.delete(next);
    next = end;
  } while (next !== first);
  expect(coast.size).toEqual(0);
});
test("locations take precedence over labels and exclude neighbouring municipalities", () => {
  expect(classify(home([226, 546], "Odenplan"))).toMatchObject({ id: "birka", source: "point" });
  expect(classify({ ...home([325, 263]), municipality: "Solna" }).district).toBe("Solna");
  expect(classify(home([900, 730], "Vasastan Odenplan"))?.district).toBe("Norrmalm");
  expect(classify(home([705, 165], "Östermalm"))?.id).toBe("sibir");
});
test("both sides of a boundary are held out and absent points never become zero", () => {
  const homes = [
    home([364, 495]),
    home([360, 495]),
    home([368, 495]),
    home([226, 546]),
    { municipality: "Stockholm", area: "vasastan_rodabergen", latitude: "", longitude: "" },
    { municipality: "Stockholm", area: "Vasastan Norrmalm" },
    { municipality: "Stockholm", area: "Hagastaden" },
    home([-3000, 9000]),
  ];
  const result = summarise(homes);
  expect(result).toMatchObject({
    assigned: 2,
    labels: 1,
    edge: 3,
    missing: 1,
    outside: 1,
    counts: { birka: 1, roda: 1 },
  });
  expect(Object.values(result.counts).reduce((a, b) => a + b, 0)).toEqual(result.assigned);
});
test("review uses the actual filtered period without applying the raw inner-city label test", () => {
  const row: MarketRow = {
    ...home([226, 546], "Birkastan"),
    property_type: "Lägenhet",
    living_area: 60,
    rooms: 2,
    floor: 1,
    sold_price: 7200000,
    sold_date: "2026-03-10",
    listing_price: null,
    balcony: null,
    elevator: null,
    construction_year: null,
    monthly_fee: null,
  };
  const sales = reviewSales(
    [
      row,
      { ...row, rooms: 1 },
      { ...row, sold_date: "2025-03-01" },
      { ...row, sold_date: "2026-09-10" },
    ],
    filtersFor({}),
    "2026-04-02",
  );
  expect(sales).toMatchObject({
    assigned: 1,
    counts: { birka: 1 },
    start: "2025-04",
    end: "2026-03-10",
  });
  expect(sales).not.toHaveProperty("latitude");
});
