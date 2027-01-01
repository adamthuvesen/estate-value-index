import { atlas, canonical, locate, lookup, zoneKey } from "../geography";
import { drawing } from "../geography/drawing";
import { geoJson, inspectPoint, lonLat, type Point } from "../vasastan";
import { analyse, filtersFor, type MarketRow } from "../market";

function at(p: Point, municipality = "Stockholm") {
  const [longitude, latitude] = lonLat(p);
  return { longitude, latitude, municipality, area: "Unspecified" };
}
test("every map label, report key and shared drawing resolves to its own neighbourhood", () => {
  expect(new Set(atlas.map((d) => d.id)).size).toBe(atlas.length);
  for (const d of atlas) {
    const map = drawing(d);
    expect(lookup(d.name)?.district).toBe(d);
    expect(new Set(d.zones.map((z) => z.id)).size).toBe(d.zones.length);
    for (const z of d.zones) {
      const key = zoneKey(d.name, z.name);
      expect(canonical(key)).toBe(key);
      expect(lookup(key)?.zone).toBe(z);
      expect(locate(at(z.label, d.municipality))).toMatchObject({ key, source: "point" });
      const canvas = map.toCanvas(z.label);
      expect(map.hit(canvas).zone?.id).toBe(z.id);
      expect(map.hit(map.toCanvas(z.ring[0])).edge).toBe(true);
      expect(
        atlas.flatMap((m) => m.zones.filter((zone) => inspectPoint(z.label, [zone]).zone)),
      ).toEqual([z]);
    }
    for (const feature of geoJson(d.zones, d.id).features) {
      const ring = feature.geometry.coordinates[0];
      expect(ring[0]).toEqual(ring.at(-1));
      let winding = 0;
      for (let i = 1; i < ring.length; i++)
        winding += ring[i - 1][0] * ring[i][1] - ring[i - 1][1] * ring[i][0];
      expect(winding).toBeGreaterThan(0);
    }
  }
});
test("no polygon edges cross, including across municipal boundaries", () => {
  const turn = ([x, y]: Point, [a, b]: Point, [c, d]: Point) =>
    (a - x) * (d - y) - (c - x) * (b - y);
  const edges = atlas.flatMap((d) =>
    d.zones.flatMap((z) =>
      z.ring.map((a, i) => ({ name: z.name, a, b: z.ring[(i + 1) % z.ring.length] })),
    ),
  );
  const crossings: string[] = [];
  edges.forEach(({ name, a, b }, i) => {
    expect(a).not.toEqual(b);
    for (let n = 0; n < i; n++) {
      const { a: c, b: d } = edges[n];
      if (turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0)
        crossings.push(name + " / " + edges[n].name);
    }
  });
  expect(crossings).toEqual([]);
});
test("imprecise labels stay at district level and conflicting labels stay unresolved", () => {
  const location = (area: string) => locate({ area, municipality: "Stockholm" });
  expect(location("Stockholm – Södermalm")).toMatchObject({ key: "Södermalm", source: "missing" });
  expect(location("Södermalm Katarina").key).toBe("Södermalm");
  expect(location("Vasastan Norrmalm").source).toBe("unmapped");
  expect(location("Vasastan Birkastan").key).toBe("Vasastan · Birkastan");
  expect(locate({ area: "Birkastan", municipality: "Solna" }).key).toBe("Solna");
});
test("district totals and medians count each sale once including edge cases, without altering the input", () => {
  const district = atlas.find((d) => d.name === "Södermalm")!;
  const [first, second] = district.zones;
  const sale = (p: Point, price: number): MarketRow =>
    Object.freeze({
      ...at(p),
      area: "Södermalm",
      property_type: "Lägenhet",
      living_area: 60,
      rooms: 2,
      floor: 2,
      sold_price: price,
      sold_date: "2026-03-10",
      listing_price: null,
      balcony: null,
      elevator: null,
      construction_year: null,
      monthly_fee: null,
    });
  const rows = [
    sale(first.label, 6e6),
    sale(first.label, 7e6),
    sale(second.label, 9e6),
    sale(first.ring[0], 8e6),
  ];
  const report = (area: string) => analyse(rows, "area", filtersFor({ area }), "2026-04-02")!;
  const summary = report(district.name);
  expect(summary.overall).toMatchObject({ count: 4, price: 7500000 });
  expect(summary.districts[0].children?.map((c) => c.count)).toEqual([2, 1]);
  expect(report(zoneKey(district.name, first.name)).overall).toMatchObject({
    count: 2,
    price: 6500000,
  });
  expect(rows[0].area).toBe("Södermalm");
});
