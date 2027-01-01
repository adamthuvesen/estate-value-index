import { isOffline } from "./local-mode";
import { verifiedFile } from "./verified-file";
import { collidingIds, addressKey, parseListing, type Listing, type Location } from "./listings";
import { middle } from "./market";

export function hasLocalListings() {
  return !!(
    process.env.FOLIO_LISTINGS_FILE &&
    process.env.FOLIO_LISTINGS_SHA256 &&
    process.env.FOLIO_LISTINGS_DATE &&
    isOffline()
  );
}
// Follow the offline H2 geocoding rule. Keep only matching building points in memory.
export function buildingLocations(archive: string, addresses: Set<string>) {
  const points = new Map<string, Location[]>();
  for (const line of archive.split("\n")) {
    if (!line.trim()) continue;
    const row = JSON.parse(line);
    if (
      row.municipality !== "Stockholm" ||
      typeof row.address !== "string" ||
      !row.sold_date ||
      row.sold_date >= "2026-06-01"
    )
      continue;
    const key = addressKey(row.address);
    if (!addresses.has(key)) continue;
    const latitude = Number(row.latitude),
      longitude = Number(row.longitude);
    if (!(latitude >= 58 && latitude <= 61 && longitude >= 16 && longitude <= 20)) continue;
    const group = points.get(key) ?? [];
    group.push({ latitude, longitude });
    points.set(key, group);
  }
  const result = new Map<string, Location>();
  for (const [key, group] of points) {
    const lat = group.map((p) => p.latitude),
      lon = group.map((p) => p.longitude);
    if (Math.max(...lat) - Math.min(...lat) > 0.001 || Math.max(...lon) - Math.min(...lon) > 0.002)
      continue;
    result.set(key, { latitude: middle(lat)!, longitude: middle(lon)! });
  }
  return result;
}
async function buildingLeads() {
  const { EVI_BUILDINGS_FILE: file, EVI_BUILDINGS_SHA256: digest } = process.env;
  const result = new Map<string, NonNullable<Listing["buildingLead"]>>();
  if (!file || !digest) return result;
  const source = await verifiedFile(file, digest)
    .then((body) => JSON.parse(body))
    .catch(() => null);
  if (!source || source.snapshotSha256 !== process.env.FOLIO_LISTINGS_SHA256) return result;
  for (const [id, value] of Object.entries(source.listings ?? {})) {
    if (!value || typeof value !== "object") continue;
    const association =
      "association" in value && typeof value.association === "string"
        ? value.association.trim().slice(0, 120)
        : null;
    const floors =
      "floors" in value &&
      typeof value.floors === "number" &&
      Number.isInteger(value.floors) &&
      value.floors > 0 &&
      value.floors <= 200
        ? value.floors
        : null;
    if (association || floors) result.set(id, { association, floors });
  }
  return result;
}
async function load(): Promise<Listing[]> {
  if (!hasLocalListings()) throw Error("Local snapshot not configured");
  const date = process.env.FOLIO_LISTINGS_DATE!;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)))
    throw Error("Missing snapshot date");
  const source = JSON.parse(
    await verifiedFile(process.env.FOLIO_LISTINGS_FILE!, process.env.FOLIO_LISTINGS_SHA256!),
  );
  if (!Array.isArray(source.listings) || source.listings.length !== source.count)
    throw Error("Incomplete snapshot");
  const addresses = new Set<string>();
  for (const item of source.listings)
    if (typeof item?.address === "string") addresses.add(addressKey(item.address));
  const locations =
    process.env.FOLIO_GEO_FILE && process.env.FOLIO_GEO_SHA256
      ? buildingLocations(
          await verifiedFile(process.env.FOLIO_GEO_FILE, process.env.FOLIO_GEO_SHA256),
          addresses,
        )
      : new Map<string, Location>();
  const leads = await buildingLeads();
  const homes = new Map<string, Listing>();
  for (const item of source.listings) {
    const home = parseListing(item, date, locations);
    if (home) homes.set(home.url, home);
  }
  if (!homes.size) throw Error("No usable apartments");
  const listings = [...homes.values()];
  const collisions = collidingIds(listings);
  for (const home of listings) {
    const id = home.input.listing_id;
    const lead = leads.get(home.url) ?? (!collisions.has(id) && leads.get(id));
    if (lead) home.buildingLead = lead;
  }
  return listings;
}
let cached: Promise<Listing[]> | undefined;
export function getListings() {
  return (cached ??= load().catch((error) => {
    cached = undefined;
    throw error;
  }));
}
