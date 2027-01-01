import type { Sale } from "./comparables";

function numeric(value: unknown) {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function matchDetails(home: { rooms?: unknown; floor?: unknown }) {
  const rooms = numeric(home.rooms);
  return { rooms: rooms !== null && rooms > 0 ? rooms : null, floor: numeric(home.floor) };
}

// A display heuristic, independent of price and model estimates. One unit of
// mismatch is half a year, 250 m or 10% in size. Ignore missing subject fields.
// An unreported sale detail sits between an exact match and a clear mismatch.
export function bestMatches(
  sales: Sale[],
  home: { living_area: number | string; rooms?: unknown; floor?: unknown },
) {
  const size = Number(home.living_area);
  const { rooms, floor } = matchDetails(home);
  const latest = sales.reduce((date, s) => (date > s.date ? date : s.date), "");
  const reference = Date.parse(latest);
  return sales
    .map((sale) => {
      const age = (reference - Date.parse(sale.date)) / 86400000;
      const roomGap = rooms == null ? 0 : sale.rooms == null ? 0.5 : Math.abs(rooms - sale.rooms);
      const floorGap = floor == null ? 0 : sale.floor == null ? 1 : Math.abs(floor - sale.floor);
      const cost =
        age / 180 +
        (sale.metres ?? 0) / 250 +
        Math.abs(sale.size - size) / (size * 0.1) +
        Math.min(roomGap, 2) * 0.6 +
        Math.min(floorGap, 4) * 0.12;
      return { sale, cost };
    })
    .sort((a, b) => a.cost - b.cost || b.sale.date.localeCompare(a.sale.date))
    .map(({ sale }) => sale);
}
