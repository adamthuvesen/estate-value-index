import { examples } from "../examples";
import { median, valueHome, type Report } from "../model";
import { filterSales, initialFilters } from "../sales";
import { parseSubject } from "@/lib/comparables";

const example = examples[0];
const source = example.comparisons!.sales;

test("reordering and filtering keep the same sale objects for the map and bid", () => {
  const before = [...source];
  const matches = filterSales(example, initialFilters);
  const nearest = filterSales(example, { ...initialFilters, sort: "nearest" });
  expect(matches).not.toEqual(nearest);
  expect(nearest.map((s) => s.metres)).toEqual([90, 132, 174, 205, 273, 310, 380, 445]);
  const edited = { ...initialFilters, distance: 300, exact: true };
  for (const sort of ["match", "nearest", "price", "latest"] as const) {
    const sales = filterSales(example, { ...edited, sort });
    expect(sales).toHaveLength(4);
    expect(sales.every((s) => s === source[s.id])).toBe(true);
    expect(median(sales)).toBe(median(filterSales(example, edited)));
    expect(sales.every((s) => s.rooms === +example.input.rooms && s.metres! <= 300)).toBe(true);
    if (sort === "price")
      expect(sales[0].pricePerSqm).toBe(Math.min(...sales.map((s) => s.pricePerSqm)));
    if (sort === "latest") expect(sales[0].date).toBe("2026-12-12");
  }
  expect(source).toEqual(before);
  expect(filterSales(example, { ...initialFilters, distance: 50 })).toEqual([]);
});

test("missing coordinates and room count leave area matches usable", () => {
  const sales = source.map((s) => ({ ...s, metres: null, angle: null })).reverse();
  const report: Report = {
    ...example,
    input: { ...example.input, rooms: "", floor: "", latitude: "", longitude: "" },
    comparisons: { kind: "area", sales },
  };
  const filtered = filterSales(report, { distance: 50, exact: true, sort: "latest" });
  expect(filtered.map((s) => s.date)).toEqual(source.map((s) => s.date));
  expect(filterSales(report, { ...initialFilters, sort: "nearest" })).toEqual(
    filterSales(report, initialFilters),
  );
});

test("the report sends optional matching details but never prices to comparable selection", async () => {
  const request = jest
    .spyOn(global, "fetch")
    .mockImplementation(async (path) =>
      path === "/api/comparables"
        ? Response.json({ kind: "area", sales: [] })
        : new Response(null, { status: 503 }),
    );
  try {
    await valueHome(
      "Home",
      { ...example.input, rooms: "2.5", floor: "0", listing_price: "7000000" },
      new AbortController().signal,
    );
    const call = request.mock.calls.find(([path]) => path === "/api/comparables");
    const body = JSON.parse(String(call?.[1]?.body));
    expect(parseSubject(body)).toMatchObject({ rooms: 2.5, floor: 0 });
    expect(body).not.toHaveProperty("listing_price");
    expect(body).not.toHaveProperty("sold_price");
  } finally {
    request.mockRestore();
  }
});
