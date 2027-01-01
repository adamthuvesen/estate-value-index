import type { EstimateRange } from "./estimate-range";
import { listingKind, type ListingIdentity } from "./booli-listing-parser";
import { locate, areaMatches } from "./geography";
import type { PredictionInput } from "./prediction-types";
import { innerCity } from "./market";

export type Stage = "For sale" | "Bidding" | "Upcoming" | "Unconfirmed";
export type Listing = {
  name: string;
  input: PredictionInput;
  url: string;
  stage: Stage;
  viewing: string;
  date: string;
  year: number | null;
  buildingMatch: boolean;
  buildingLead?: { association: string | null; floors: number | null };
  displayedPrice: number | null;
};
// Keep the tracker input schema stable. Legacy numeric lookups must be unique.
export function findListing(homes: Listing[], ref: ListingIdentity) {
  const matches = homes.filter(
    (h) => h.input.listing_id === ref.id && (!ref.kind || listingKind(h.url, ref.id) === ref.kind),
  );
  return matches.length === 1 ? matches[0] : null;
}

// Sidecars generated before URL keys use numeric IDs. Never join an ambiguous ID.
export function collidingIds(homes: Listing[]) {
  const ids = new Set<string>(),
    collisions = new Set<string>();
  for (const home of homes) {
    const id = home.input.listing_id;
    if (ids.has(id)) collisions.add(id);
    ids.add(id);
  }
  return collisions;
}
export const searchDefaults = {
  minPrice: 6,
  maxPrice: 9,
  minSize: 50,
  maxSize: 75,
  rooms: 2,
  fee: 0,
  inner: true,
  above: true,
  unpriced: false,
};
export type Criteria = typeof searchDefaults;
export function isCriteria(value: unknown): value is Criteria {
  if (!value || typeof value !== "object") return false;
  const c = value as Criteria;
  return (
    [c.inner, c.above, c.unpriced].every((v) => typeof v === "boolean") &&
    [c.minPrice, c.maxPrice, c.minSize, c.maxSize, c.rooms, c.fee].every(
      (v) => Number.isFinite(v) && v >= 0,
    ) &&
    c.maxPrice > 0 &&
    c.minPrice <= c.maxPrice &&
    c.minSize > 0 &&
    c.minSize <= c.maxSize &&
    c.rooms > 0
  );
}
export interface ListingQuery {
  criteria: Criteria;
  scope: "profile" | "unpriced" | "all";
  search: string;
  area: string;
  status: string;
  order: "priority" | "price" | "size" | "fee" | "unit";
  balcony: boolean;
  lift: boolean;
  viewing: boolean;
  page: number;
}
export const initialQuery: ListingQuery = {
  criteria: searchDefaults,
  scope: "profile",
  search: "",
  area: "",
  status: "",
  order: "priority",
  balcony: false,
  lift: false,
  viewing: false,
  page: 1,
};
export const listingPageSize = 10;
export interface ListingPage {
  items: Listing[];
  ranges?: Record<string, EstimateRange>;
  total: number;
  page: number;
  pages: number;
  date: string;
  count: number;
  unpriced: number;
  matches: number;
  areas: string[];
}
type RecordFields = Record<string, unknown>;
export type Location = { latitude: number; longitude: number };
export const addressKey = (s: string) => s.toLowerCase().trim().replace(/\s+/g, " ");
const stages = new Map<string, Stage>([
  ["Till salu", "For sale"],
  ["Nu till salu", "For sale"],
  ["Budgivning pågår", "Bidding"],
  ["Snart till salu", "Upcoming"],
]);
const positive = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
// Read the structured attributes only. A multi-unit project is not one comparable home.
export function parseListing(
  raw: unknown,
  date: string,
  locations: Map<string, Location>,
): Listing | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as RecordFields;
  if (
    r.type !== "Lägenhet" ||
    r.city !== "Stockholm" ||
    !["annons", "bostad"].includes(text(r.kind))
  )
    return null;
  const id = text(r.id),
    url = text(r.url),
    name = text(r.address),
    area = text(r.neighborhood);
  if (!/^\d+$/.test(id) || url !== "https://www.booli.se/" + r.kind + "/" + id || !name || !area)
    return null;
  const size = r.areaMinM2,
    rooms = r.roomsMin;
  if (!positive(size) || size !== r.areaMaxM2 || !positive(rooms) || rooms !== r.roomsMax)
    return null;
  const displayedPrice =
    positive(r.priceMinSek) && r.priceMinSek === r.priceMaxSek ? r.priceMinSek : null;
  const stage = stages.get(text(r.status)) ?? "Unconfirmed";
  // A price shown during bidding could be the latest bid. Never use it as an asking price.
  const ask = stage === "Bidding" ? null : displayedPrice;
  const location = locations.get(addressKey(name));
  const features = Array.isArray(r.amenities) ? r.amenities : [];
  const year = positive(r.buildYear) ? r.buildYear : null;
  const floor = typeof r.floor === "number" && r.floor >= -20 && r.floor <= 200 ? r.floor : null;
  return {
    name,
    url,
    date,
    stage,
    year,
    displayedPrice,
    buildingMatch: !!location,
    viewing: text(r.viewing).slice(0, 60),
    input: {
      listing_id: id,
      listing_price: ask ? String(ask) : "",
      model: "auto",
      area,
      municipality: "Stockholm",
      property_type: "Lägenhet",
      living_area: String(size),
      rooms: String(rooms),
      floor: floor == null ? "" : String(floor),
      days_on_market: "",
      monthly_fee:
        positive(r.feeMinSekMonth) && r.feeMinSekMonth === r.feeMaxSekMonth
          ? String(r.feeMinSekMonth)
          : "",
      construction_year: year && year >= 1800 && year <= 2100 ? String(year) : "",
      balcony: features.includes("Balkong") ? "true" : "",
      elevator: features.includes("Hiss") ? "true" : "",
      latitude: location ? String(location.latitude) : "",
      longitude: location ? String(location.longitude) : "",
    },
  };
}
export function fitsProfile({ input: d }: Listing, c = searchDefaults) {
  return (
    (!c.inner || innerCity(d)) &&
    +d.living_area >= c.minSize &&
    +d.living_area <= c.maxSize &&
    +d.rooms >= c.rooms &&
    (!c.above || +d.floor > 0) &&
    (!c.fee || (d.monthly_fee !== "" && +d.monthly_fee <= c.fee))
  );
}
const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
export function listingPage(homes: Listing[], q: ListingQuery): ListingPage {
  const c = q.criteria;
  const matches = (home: Listing) => {
    const price = home.input.listing_price;
    return (
      fitsProfile(home, c) &&
      (price ? +price >= c.minPrice * 1e6 && +price <= c.maxPrice * 1e6 : c.unpriced)
    );
  };
  const needle = normalize(q.search);
  const rows = homes.filter((r) => {
    if (q.scope === "profile" && !matches(r)) return false;
    if (q.scope === "unpriced" && r.input.listing_price) return false;
    if ((q.status && q.status !== r.stage) || (q.area && !areaMatches(r.input, q.area)))
      return false;
    if (
      (q.balcony && !r.input.balcony) ||
      (q.lift && !r.input.elevator) ||
      (q.viewing && !r.viewing)
    )
      return false;
    return (
      !needle || normalize(r.name + " " + r.input.area + " " + locate(r.input).key).includes(needle)
    );
  });
  const metric = (r: Listing) => {
    const d = r.input,
      ask = Number(d.listing_price) || Infinity;
    switch (q.order) {
      case "price":
        return ask;
      case "unit":
        return ask / +d.living_area;
      case "fee":
        return Number(d.monthly_fee) || Infinity;
      case "size":
        return -Number(d.living_area);
      default:
        return (
          (matches(r) ? 0 : fitsProfile(r, c) ? 100 : 200) +
          ["For sale", "Bidding", "Upcoming", "Unconfirmed"].indexOf(r.stage) * 10 +
          Number(!r.buildingMatch) * 4 +
          Number(!d.construction_year) +
          Number(!d.monthly_fee) +
          Number(!r.viewing)
        );
    }
  };
  rows.sort((a, b) => metric(a) - metric(b));
  const pages = Math.max(1, Math.ceil(rows.length / listingPageSize)),
    page = Math.min(pages, Math.max(1, Math.trunc(q.page) || 1));
  return {
    page,
    pages,
    items: rows.slice((page - 1) * listingPageSize, page * listingPageSize),
    total: rows.length,
    date: homes[0]?.date ?? "",
    count: homes.length,
    unpriced: homes.filter((r) => !r.input.listing_price).length,
    matches: homes.filter(matches).length,
    areas: Array.from(
      new Set(
        homes.flatMap(({ input }) => {
          const p = locate(input);
          return [p.key, p.district];
        }),
      ),
    ).sort((a, b) => a.localeCompare(b, "sv")),
  };
}
