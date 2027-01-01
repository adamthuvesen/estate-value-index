import { locate, vasastan, type HomeLocation } from "./index";
import type { DistrictMap } from "./types";
import { matchesSale, saleWindow, type Filters, type MarketRow } from "../market";
import type { Listing } from "../listings";

// Emit aggregate counts only. Unresolved records never enter a neighbourhood count.
export function summarise(homes: HomeLocation[], district: DistrictMap = vasastan) {
  const counts: Record<string, number> = Object.fromEntries(district.zones.map((z) => [z.id, 0]));
  let assigned = 0,
    labels = 0,
    edge = 0,
    outside = 0,
    missing = 0;
  for (const home of homes) {
    const result = locate(home);
    if (result.district !== district.name || result.source === "unmapped") continue;
    if (result.id) {
      counts[result.id]++;
      assigned++;
      if (result.source === "label") labels++;
    } else if (result.source === "edge") edge++;
    else if (result.source === "outside") outside++;
    else missing++;
  }
  return {
    counts,
    total: assigned + missing + outside + edge,
    assigned,
    labels,
    edge,
    outside,
    missing,
  };
}
export function reviewSales(
  source: MarketRow[],
  f: Filters,
  today: string,
  district: DistrictMap = vasastan,
) {
  const window = saleWindow(source, f, today);
  if (!window) return null;
  const { valid, end, months } = window;
  return {
    start: months[0],
    end,
    ...summarise(
      valid.filter((r) => matchesSale(r, f, months[0])),
      district,
    ),
  };
}
export function reviewListings(homes: Listing[], district: DistrictMap = vasastan) {
  return {
    date: homes[0]?.date,
    ...summarise(
      homes.map((h) => h.input),
      district,
    ),
  };
}
