import { fitsProfile, type Criteria, type Listing } from "./listings";

export type Forecast = {
  asOf?: string;
  price: number;
  lower: number;
  upper: number;
  primary: "candidate" | "reference";
  confidence: string;
};
export type TrackedHome = {
  home: Listing;
  firstSeen: string;
  firstAsk: number | null;
  ask: number | null;
  independent: Forecast;
  listed: Forecast | null;
};
export type Stats = {
  n: number;
  mae: number | null;
  referenceMae: number | null;
  candidateMae: number | null;
  high: number;
};
export type Results = { independent: Stats; listed: Stats };
export type BriefData = {
  capturedAt: string;
  snapshotDate: string;
  homes: TrackedHome[];
  summary: Results & {
    tracked: number;
    active: number;
    priced: number;
    profileGap: Stats;
    profileOther: Stats;
    pending: number;
    settled: number;
    excluded: number;
    profile: Results;
  };
};
export type Lane = "review" | "unpriced" | "watch";
export function offerPlan(estimate: number, ceiling: number, margin: number, reserve = 0) {
  const limit = Math.max(0, Math.floor(Math.min(estimate, ceiling - reserve)));
  const target = Math.min(limit, Math.floor((estimate * (100 - margin)) / 100));
  return { limit, target };
}
export function reviewGap(independent: number, listed: number | null) {
  return listed != null && independent - listed >= 500000;
}
export function opportunities(
  data: TrackedHome[],
  c: Criteria,
  ceiling: number,
  margin: number,
  reserveFor: (home: Listing) => number = () => 0,
) {
  return data
    .flatMap((record) => {
      const { home, ask, independent, listed, firstAsk } = record;
      if (!fitsProfile(home, c)) return [];
      const lower = c.minPrice * 1e6,
        upper = c.maxPrice * 1e6;
      const value = independent.price;
      const cut = ask != null && firstAsk != null && firstAsk > ask ? firstAsk - ask : 0;
      const inRange = value >= lower && value <= upper;
      if (ask == null ? !inRange : ask < lower || (ask > upper && !inRange)) return [];
      const reserve = reserveFor(home);
      const plan = offerPlan(value, ceiling, margin, reserve);
      const flag = reviewGap(value, listed?.price ?? null);
      const gap = ask == null ? null : plan.target - ask;
      const lane: Lane =
        ask == null ? "unpriced" : ask <= upper && gap != null && gap >= 0 ? "review" : "watch";
      // A low asking price alone is weak evidence. Sort by the cost of the
      // listed estimate against the target, with weak locations last.
      const headroom = plan.target - (listed?.price ?? value);
      const weak = independent.confidence === "unavailable" || !home.buildingMatch;
      return [{ ...record, ...plan, lane, gap, cut, headroom, weak, flag, reserve }];
    })
    .sort((a, b) => {
      if (a.lane !== b.lane) return a.lane.localeCompare(b.lane);
      return (
        Number(a.weak || a.flag) - Number(b.weak || b.flag) ||
        (a.lane === "unpriced"
          ? a.independent.price - b.independent.price
          : a.lane === "watch"
            ? (b.gap ?? 0) - (a.gap ?? 0)
            : b.headroom - a.headroom) ||
        b.cut - a.cut ||
        a.home.name.localeCompare(b.home.name, "sv")
      );
    });
}
