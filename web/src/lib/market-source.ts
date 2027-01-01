import { listingKind, type ListingKind } from "./booli-listing-parser";
import { getAreaOverviewList } from "./area-overview";
import { hasLocalListings } from "./listing-source";
import { usesLocalRelease } from "./local-mode";
import { localRelease } from "./local-release";
import type { MarketRow } from "./market";
import { getValueAnalysisData } from "./value-analysis-cache";
import type { ValueProperty } from "./value-finder-types";
import { verifiedFile } from "./verified-file";

export type MarketSale = MarketRow &
  Pick<ValueProperty, "listing_id" | "address" | "url" | "days_on_market"> & {
    kind?: ListingKind | null;
  };

// The archive contains additional private fields. Only project what the
// market, comparables and prefill views consume.
function projectSale(row: MarketSale & { listing_url?: string }): MarketSale {
  return {
    listing_id: row.listing_id,
    kind: listingKind(row.listing_url ?? row.url, row.listing_id),
    area: row.area,
    municipality: row.municipality,
    latitude: row.latitude,
    longitude: row.longitude,
    sold_price: row.sold_price,
    listing_price: row.listing_price,
    living_area: row.living_area,
    rooms: row.rooms,
    floor: row.floor,
    monthly_fee: row.monthly_fee,
    construction_year: row.construction_year,
    balcony: row.balcony,
    elevator: row.elevator,
    property_type: row.property_type,
    sold_date: row.sold_date?.slice(0, 10) ?? null,
    address: null,
    url: null,
    days_on_market: null,
  };
}

async function loadSales() {
  const { snapshot, version, notes } = await localRelease();
  const raw = JSON.parse(await verifiedFile(process.env.FOLIO_SNAPSHOT!, snapshot.sha256));
  if (!Array.isArray(raw) || raw.length !== snapshot.sales) throw Error("Incomplete local sales");
  const properties = raw.map(projectSale);
  const areas = [...new Set(properties.map((row) => row.area).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, "sv"),
  );
  return { properties, areas, version, notes };
}

let cached: ReturnType<typeof loadSales> | undefined;
function localSales() {
  return (cached ??= loadSales().catch((error) => {
    cached = undefined;
    throw error;
  }));
}

export async function marketSource(): Promise<MarketSale[]> {
  return usesLocalRelease()
    ? (await localSales()).properties
    : (await getValueAnalysisData()).properties;
}

export async function folioEdition() {
  const listings = hasLocalListings();
  const tracker = !!process.env.EVI_TRACKER_FILE && listings;
  if (usesLocalRelease()) {
    const { areas, version, notes } = await localSales();
    return { areas, version, notes, tracker, listings, synthetic: false };
  }
  const areas = await getAreaOverviewList()
    .then((rows) => rows.map((row) => row.display_name).sort((a, b) => a.localeCompare(b, "sv")))
    .catch(() => []);
  return {
    areas,
    listings,
    tracker,
    synthetic: process.env.FOLIO_SYNTHETIC === "true",
    version: "",
    notes: "",
  };
}
export type Edition = Awaited<ReturnType<typeof folioEdition>>;
