import { bestMatches, matchDetails } from "./comparables-ranking";
import { locate, areaMatches } from "./geography";
import { listingKind, saleKind, type ListingKind } from "./booli-listing-parser";
import type { MarketSale } from "./market-source";

export interface Subject {
  area: string;
  municipality: string;
  listing_id: string;
  kind?: ListingKind;
  property_type: string;
  living_area: number;
  rooms?: number | null;
  floor?: number | null;
  latitude: number | null;
  longitude: number | null;
}
export interface Sale {
  id: number;
  name: string;
  metres: number | null;
  angle: number | null;
  size: number;
  rooms: number | null;
  floor: number | null;
  date: string;
  sold: number;
  pricePerSqm: number;
}
export interface Comparisons {
  kind: "distance" | "area";
  sales: Sale[];
}

function coordinate(raw: unknown, limit: number) {
  if (raw == null || (typeof raw === "string" && !raw.trim())) return null;
  if (typeof raw !== "string" && typeof raw !== "number") return NaN;
  const n = Number(raw);
  return Number.isFinite(n) && Math.abs(n) <= limit ? n : NaN;
}
export function parseSubject(raw: unknown): Subject | null {
  if (!raw || typeof raw !== "object") return null;
  const v = raw as Record<string, unknown>;
  const latitude = coordinate(v.latitude, 90),
    longitude = coordinate(v.longitude, 180);
  const living_area = coordinate(v.living_area, Infinity);
  if (
    !living_area ||
    living_area <= 0 ||
    Number.isNaN(latitude) ||
    Number.isNaN(longitude) ||
    (latitude == null) !== (longitude == null)
  )
    return null;
  const field = (k: string) => (typeof v[k] === "string" ? v[k].trim() : "");
  const area = field("area"),
    municipality = field("municipality"),
    property_type = field("property_type");
  if (!area || !municipality || !property_type) return null;
  const { rooms, floor } = matchDetails(v);
  const kind = listingKind(v.listing_url, field("listing_id"));
  return {
    latitude,
    longitude,
    living_area,
    area,
    municipality,
    property_type,
    listing_id: field("listing_id"),
    ...(kind && { kind }),
    ...(rooms != null ? { rooms } : {}),
    ...(floor != null ? { floor } : {}),
  };
}

// A local tangent plane is sufficient within 500 m. North is up in SVG space.
// Return rounded relative locations only, never the source coordinates or address.
function offset(subject: Subject, row: MarketSale) {
  const { latitude: lat, longitude: lon } = row;
  if (
    subject.latitude === null ||
    subject.longitude === null ||
    lat == null ||
    lon == null ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    Math.abs(lat) > 90 ||
    Math.abs(lon) > 180
  )
    return null;
  const radians = Math.PI / 180;
  const y = (subject.latitude - lat) * radians * 6371000;
  const x =
    (lon - subject.longitude) *
    radians *
    6371000 *
    Math.cos(((lat + subject.latitude) * radians) / 2);
  const distance = Math.hypot(x, y);
  if (distance > 500) return null;
  return { metres: Math.round(distance), angle: Math.round(Math.atan2(y, x) / radians) };
}
const equal = (value: string | null, other: string) =>
  !!value &&
  value
    .replaceAll("_", " ")
    .localeCompare(other.replaceAll("_", " "), "en", { sensitivity: "base" }) === 0;

// Exclude a possible self-match unless the two namespaces are known to differ.
function couldBeSubject(subject: Subject, row: MarketSale) {
  if (row.listing_id !== subject.listing_id) return false;
  const kind = saleKind(row);
  return !kind || !subject.kind || kind === subject.kind;
}

export function findComparables(
  subject: Subject,
  properties: MarketSale[],
  today: string,
): Comparisons {
  const spatial = subject.latitude !== null && subject.longitude !== null;
  const place = locate(subject);
  const nearby: Sale[] = [],
    area: Sale[] = [],
    neighbourhood: Sale[] = [];
  for (const row of properties) {
    const size = row.living_area,
      date = row.sold_date;
    if (
      !size ||
      !Number.isFinite(size) ||
      Math.abs(size - subject.living_area) > subject.living_area * 0.2 ||
      !date ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      date > today ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date ||
      row.sold_price <= 0 ||
      !Number.isFinite(row.sold_price) ||
      couldBeSubject(subject, row) ||
      row.property_type !== subject.property_type
    )
      continue;
    const position = offset(subject, row);
    const sameArea =
      equal(row.municipality, subject.municipality) &&
      (place.source === "unmapped"
        ? equal(row.area, subject.area)
        : areaMatches(row, place.district));
    if (!position && !sameArea) continue;
    const sale: Sale = {
      id: 0,
      name: "",
      size,
      date,
      sold: row.sold_price,
      ...matchDetails(row),
      pricePerSqm: Math.round(row.sold_price / size),
      angle: null,
      metres: null,
    };
    if (position) nearby.push({ ...sale, ...position });
    if (sameArea) {
      area.push(sale);
      if (place.id && areaMatches(row, place.key)) neighbourhood.push(sale);
    }
  }
  const useDistance = spatial && nearby.length > 0;
  const candidates = useDistance ? nearby : neighbourhood.length ? neighbourhood : area;
  // Select before limiting. Keep a fixed comparison set across map, report and bid.
  const sales = bestMatches(candidates, subject).slice(0, 12);
  return {
    kind: useDistance ? "distance" : "area",
    sales: sales.map((sale, id) => ({
      ...sale,
      id,
      name: "Sale " + String(id + 1).padStart(2, "0"),
    })),
  };
}
