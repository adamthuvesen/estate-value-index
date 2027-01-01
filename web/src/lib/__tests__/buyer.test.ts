import { previewRanges, readBrief } from "../brief-source";
import { offerPlan, opportunities, reviewGap, type TrackedHome } from "../buyer";
import { searchDefaults, parseListing } from "../listings";

const date = "2026-04-02";
const listing = parseListing(
  {
    type: "Lägenhet",
    city: "Stockholm",
    neighborhood: "Östermalm",
    address: "Test 1",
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
  },
  date,
  new Map(),
)!;
const home = { ...listing, buildingMatch: true };
const point = {
  price: 8e6,
  primary: "reference" as const,
  lower: 7e6,
  upper: 9e6,
  confidence: "medium",
};
const item: TrackedHome = {
  home,
  firstSeen: date,
  ask: 7e6,
  firstAsk: 7.4e6,
  independent: point,
  listed: { ...point, price: 7.6e6 },
};
const stats = { n: 0, mae: null, referenceMae: null, candidateMae: null, high: 0 };
const profile = { listed: stats, independent: stats };
const projection = {
  snapshotDate: date,
  capturedAt: date,
  snapshotSha256: "test",
  components: { trial: "abc" },
  listings: { "101": item },
  recipe: "neighbourhood-v2",
  version: 1,
  summary: {
    tracked: 1,
    active: 1,
    priced: 1,
    settled: 0,
    pending: 1,
    excluded: 0,
    ...profile,
    profile,
    profileGap: stats,
    profileOther: stats,
  },
};
test("checks forecast, ask, listing and component identity together", () => {
  const read = (raw: unknown) => readBrief(raw, [home], "test", projection.components);
  expect(read(projection).homes).toEqual([item]);
  for (const change of [
    { snapshotSha256: "old" },
    { components: { trial: "different" } },
    { listings: {} },
    { listings: { 101: { ...item, ask: null } } },
    { listings: { 101: { ...item, listed: null } } },
  ]) {
    expect(() => read({ ...projection, ...change })).toThrow();
  }
});
test("reserve and discount respect the tighter cap without shifting the valuation", () => {
  expect(offerPlan(8e6, 9e6, 3)).toEqual({ limit: 8e6, target: 7760000 });
  expect(offerPlan(8e6, 8e6, 3, 1e6)).toEqual({ limit: 7e6, target: 7e6 });
  expect(offerPlan(8e6, 8e6, 3, 10e6)).toEqual({ limit: 0, target: 0 });
  expect(opportunities([item], searchDefaults, 9e6, 3, () => 2300000)[0]).toMatchObject({
    lane: "watch",
    gap: -300000,
  });
  expect(item.independent.price).toBe(8e6);
});
test("watch, review and no-ask are distinct, with verified cuts only", () => {
  const unknown = { ...item, ask: null, listed: null };
  const priced = { ...item, ask: 9.1e6 };
  const rows = opportunities([unknown, item, priced], searchDefaults, 9e6, 3);
  expect(rows.find((r) => r.lane === "unpriced")).toMatchObject({ cut: 0, gap: null });
  expect(rows.find((r) => r.lane === "watch")).toMatchObject({ ask: 9.1e6 });
  expect(rows.find((r) => r.lane === "review")).toMatchObject({ cut: 400000 });
});
test("downrank the one-sided gap without changing either price", () => {
  expect(reviewGap(8e6, 7.5e6)).toBe(true);
  expect(reviewGap(7.5e6, 8e6)).toBe(false);
  expect(reviewGap(8e6, null)).toBe(false);
  const flagged = { ...item, listed: { ...point, price: 7e6 } };
  const rows = opportunities([flagged, item], searchDefaults, 9e6, 3);
  expect(rows.map((r) => r.flag)).toEqual([false, true]);
  expect(rows[1].listed?.price).toBe(7e6);
});

test("never binds an ID-only forecast to two different listing namespaces", () => {
  const second = { ...home, url: "https://www.booli.se/bostad/101" };
  const load = (listings: object) =>
    readBrief({ ...projection, listings }, [home, second], "test", projection.components);
  expect(() => load(projection.listings)).toThrow();
  expect(load({ [second.url]: item }).homes.map((x) => x.home.url)).toEqual([second.url]);
});

test("previews use only visible, same-date independent forecasts", () => {
  const read = (independent: object) =>
    readBrief(
      { ...projection, listings: { 101: { ...item, independent } } },
      [home],
      "test",
      projection.components,
    );
  const current = read({ ...point, asOf: date });
  expect(previewRanges(current, [home], date)).toEqual({
    [home.url]: { center: 8e6, min: 7e6, max: 9e6 },
  });
  expect(previewRanges(current, [], date)).toEqual({});
  expect(previewRanges(current, [home], "2026-04-03")).toEqual({});
  expect(previewRanges(read(point), [home], date)).toEqual({});
  expect(() => read({ ...point, upper: 1 })).toThrow();
});
