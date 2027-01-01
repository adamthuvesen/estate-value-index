import { canonical, core, locate, areaMatches, maps, type HomeLocation } from "./geography";
import type { ValueProperty } from "./value-finder-types";
import { titleCaseArea } from "./format";

export type MarketRow = Pick<
  ValueProperty,
  | "area"
  | "municipality"
  | "latitude"
  | "longitude"
  | "sold_date"
  | "sold_price"
  | "listing_price"
  | "living_area"
  | "rooms"
  | "floor"
  | "monthly_fee"
  | "construction_year"
  | "balcony"
  | "elevator"
  | "property_type"
>;
export type Query = Record<string, string | string[] | undefined>;
export type View = "sales" | "areas" | "area" | "market";
export type Profile = "fit" | "budget" | "all";
export type Filters = {
  profile: Profile;
  inner: boolean;
  mapped?: boolean;
  months: number;
  area: string;
  rooms: string;
  order: string;
  page: number;
};
export const areaName = (area: string) =>
  area.includes("_") || area === area.toLowerCase() ? titleCaseArea(area) : area;
export const areaPath = (key: string) => "/area/" + encodeURIComponent(key);
export function filtersFor(query: Query): Filters {
  const param = (name: string) => (typeof query[name] === "string" ? query[name] : "");
  return {
    inner: !["all", "mapped"].includes(param("region")),
    mapped: param("region") === "mapped",
    profile: param("profile") === "all" ? "all" : param("profile") === "budget" ? "budget" : "fit",
    months: [6, 12, 24].includes(+param("months")) ? +param("months") : 12,
    area: param("area").slice(0, 160),
    rooms: ["1", "2", "3", "4+"].includes(param("rooms")) ? param("rooms") : "",
    order: ["price", "unit", "premium", "count", "name", "high"].includes(param("order"))
      ? param("order")
      : "recent",
    page: Math.max(1, Math.floor(+param("page") || 1)),
  };
}
export function marketUrl(path: string, filters: Filters, changes: Partial<Filters> = {}) {
  const f = { ...filters, area: "", order: "recent", page: 1, ...changes };
  const params = new URLSearchParams();
  if (!f.inner) params.set("region", f.mapped ? "mapped" : "all");
  if (f.profile !== "fit") params.set("profile", f.profile);
  if (f.months !== 12) params.set("months", String(f.months));
  if (f.rooms) params.set("rooms", f.rooms);
  if (f.area) params.set("area", f.area);
  if (f.order !== "recent") params.set("order", f.order);
  if (f.page > 1) params.set("page", String(f.page));
  return path + (params.size ? "?" + params : "");
}
export function middle(values: (number | undefined | null)[]) {
  const ordered = values
    .filter((n): n is number => n != null && Number.isFinite(n))
    .sort((a, b) => a - b);
  if (!ordered.length) return null;
  const mid = Math.floor(ordered.length / 2);
  return (ordered[mid] + ordered[Math.floor((ordered.length - 1) / 2)]) / 2;
}

export interface Transaction {
  parent: string;
  area: string;
  date: string;
  price: number;
  size: number;
  rooms: number | null;
  floor: number | null;
  fee: number | null;
  built: number | null;
  ask: number | null;
  unit: number;
  premium: number | null;
}
export type Point = { month: string; count: number; unit: number | null; price: number | null };
export interface District {
  children?: District[];
  key: string;
  name: string;
  count: number;
  price: number;
  unit: number;
  fee: number | null;
  budget: number;
  premium: number | null;
  asks: number;
  trend: Point[];
}
const groupBy = <T>(rows: T[], key: (row: T) => string) => {
  const groups = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    const list = groups.get(k);
    if (list) list.push(r);
    else groups.set(k, [r]);
  }
  return groups;
};
function monthsEnding(end: string, count: number) {
  const month = new Date(end.slice(0, 7) + "-01T00:00:00Z");
  return Array.from({ length: count }, (_, i) =>
    new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() - count + 1 + i, 1))
      .toISOString()
      .slice(0, 7),
  );
}
function trend(rows: Transaction[], months: string[]): Point[] {
  const groups = groupBy(rows, (r) => r.date.slice(0, 7));
  return months.map((month) => {
    const group = groups.get(month) ?? [];
    return {
      month,
      count: group.length,
      unit: group.length >= 3 ? middle(group.map((r) => r.unit)) : null,
      price: group.length >= 3 ? middle(group.map((r) => r.price)) : null,
    };
  });
}
function district(key: string, rows: Transaction[], months: string[]): District {
  return {
    key,
    name: areaName(key),
    count: rows.length,
    price: middle(rows.map((r) => r.price))!,
    unit: middle(rows.map((r) => r.unit))!,
    fee: middle(rows.map((r) => r.fee)),
    budget: rows.filter((r) => r.price >= 6000000 && r.price <= 9000000).length,
    premium: middle(rows.map((r) => r.premium)),
    asks: rows.filter((r) => r.ask != null).length,
    trend: trend(rows, months),
  };
}
export function innerCity(row: HomeLocation) {
  return row.municipality?.toLowerCase() === "stockholm" && core.has(locate(row).district);
}
export const pageSize = 15;
export function saleWindow(source: MarketRow[], f: Filters, today: string) {
  const valid = source.filter(
    (r) =>
      r.property_type === "Lägenhet" &&
      r.area &&
      Number.isFinite(r.sold_price) &&
      r.sold_price > 0 &&
      r.living_area &&
      r.living_area > 0 &&
      Number.isFinite(r.living_area) &&
      r.sold_date &&
      /^\d{4}-\d{2}-\d{2}$/.test(r.sold_date) &&
      r.sold_date <= today &&
      Number.isFinite(Date.parse(r.sold_date)),
  );
  const end = valid.reduce((last, r) => (r.sold_date! > last ? r.sold_date! : last), "");
  if (!end) return null;
  const months = monthsEnding(end, f.months);
  return { valid, end, months };
}

export function matchesSale(r: MarketRow, f: Filters, start: string) {
  const size = r.living_area!,
    price = r.sold_price;
  if (r.sold_date! < start) return false;
  if (
    f.profile !== "all" &&
    (size < 50 || size > 75 || !r.rooms || r.rooms < 2 || r.floor == null || r.floor <= 0)
  )
    return false;
  if (f.profile === "budget" && (price < 6000000 || price > 9000000)) return false;
  if (f.rooms && (r.rooms == null || (f.rooms === "4+" ? r.rooms < 4 : r.rooms !== +f.rooms)))
    return false;
  return true;
}
export function analyse(source: MarketRow[], view: View, f: Filters, today: string) {
  const window = saleWindow(source, f, today);
  if (!window) return null;
  const { valid, end, months } = window;
  if (f.area) f = { ...f, area: canonical(f.area) };
  const inScope = f.inner
    ? valid.filter(innerCity)
    : f.mapped
      ? valid.filter((r) => locate(r).source !== "unmapped")
      : valid;
  const areaKeys = Array.from(
    new Set(
      inScope.flatMap((r) => {
        const p = locate(r);
        return [p.district, p.key];
      }),
    ),
  ).sort((a, b) => areaName(a).localeCompare(areaName(b), "sv"));
  const rows: Transaction[] = [];
  for (const r of inScope) {
    const date = r.sold_date!,
      size = r.living_area!,
      price = r.sold_price;
    if (!matchesSale(r, f, months[0])) continue;
    const ask = r.listing_price && r.listing_price > 0 ? r.listing_price : null;
    rows.push({
      parent: locate(r).district,
      area: locate(r).key,
      date,
      price,
      size,
      rooms: r.rooms,
      floor: r.floor,
      fee: r.monthly_fee,
      built: r.construction_year,
      ask,
      unit: Math.round(price / size),
      premium: ask ? 100 * (price / ask - 1) : null,
    });
  }
  const municipalities = new Set(
    inScope
      .filter((r) => f.area && areaMatches(r, f.area))
      .map((r) => r.municipality)
      .filter(Boolean),
  );
  const municipality = municipalities.size === 1 ? ([...municipalities][0] ?? "") : "";
  const focused =
    (view === "sales" || view === "area") && f.area
      ? rows.filter((r) => r.area === f.area || r.parent === f.area)
      : rows;
  const overall = focused.length ? district(f.area, focused, months) : null;
  const districts =
    view === "sales"
      ? []
      : Array.from(
          groupBy(rows, (r) => r.parent),
          ([key, group]) => {
            const summary = district(key, group, months);
            if (maps.has(key))
              summary.children = Array.from(
                groupBy(
                  group.filter((r) => r.area !== key),
                  (r) => r.area,
                ),
                ([child, subset]) => district(child, subset, months),
              ).sort((a, b) => b.count - a.count);
            return summary;
          },
        ).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "sv"));
  const bands = (labels: string[], index: (r: Transaction) => number) =>
    labels.map((label, i) => {
      const group = focused.filter((r) => index(r) === i);
      return {
        label,
        count: group.length,
        unit: middle(group.map((r) => r.unit)),
        price: middle(group.map((r) => r.price)),
      };
    });
  const distribution = bands(["Under 6 M", "6–7 M", "7–8 M", "8–9 M", "Over 9 M"], (r) =>
    r.price < 6e6 ? 0 : r.price < 7e6 ? 1 : r.price < 8e6 ? 2 : r.price <= 9e6 ? 3 : 4,
  );
  const roomMix = bands(["1–1½ rooms", "2–2½ rooms", "3–3½ rooms", "4+ rooms"], (r) =>
    r.rooms == null ? -1 : Math.min(3, Math.floor(r.rooms) - 1),
  );
  const byFloor = bands(["Ground or below", "Floors 1–2", "Floors 3–4", "Floor 5+"], (r) =>
    r.floor == null ? -1 : r.floor <= 0 ? 0 : r.floor < 3 ? 1 : r.floor < 5 ? 2 : 3,
  );
  const askRows = focused.filter((r) => r.premium != null);
  const above = askRows.filter((r) => r.premium! > 0).length;
  const equal = askRows.filter((r) => r.premium === 0).length;
  const orders: Record<string, (a: Transaction, b: Transaction) => number> = {
    price: (a, b) => a.price - b.price,
    high: (a, b) => b.price - a.price,
    unit: (a, b) => a.unit - b.unit,
    premium: (a, b) => (a.premium ?? Infinity) - (b.premium ?? Infinity),
  };
  const sort = view === "sales" ? orders[f.order] : undefined;
  focused.sort((a, b) => sort?.(a, b) || b.date.localeCompare(a.date));
  const pages = Math.max(1, Math.ceil(focused.length / pageSize));
  const page = view === "sales" ? Math.min(pages, f.page) : 1;
  const start = (page - 1) * pageSize;
  return {
    filters: { ...f, page },
    end,
    months,
    areaKeys,
    municipality,
    overall,
    districts,
    distribution,
    roomMix,
    byFloor,
    above,
    equal,
    pages,
    sales: view === "areas" ? [] : focused.slice(start, start + (view === "sales" ? pageSize : 5)),
  };
}
export type MarketData = NonNullable<ReturnType<typeof analyse>>;
