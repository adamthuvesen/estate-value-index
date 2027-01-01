import { NextRequest, NextResponse } from "next/server";
import { listingIdentity, saleKind } from "@/lib/booli-listing-parser";
import { validateBooliUrl } from "@/lib/booli-url";
import { titleCaseArea } from "@/lib/format";
import type { ListingPrefillResponse } from "@/lib/prediction-types";
import { marketSource, type MarketSale } from "@/lib/market-source";

export const runtime = "nodejs";

// Look up the supplied id in our own dataset. Never fetch the URL.
function toPrefill(property: MarketSale, sourceUrl: string): ListingPrefillResponse {
  return {
    listing_id: property.listing_id,
    address: property.address,
    listing_price: property.listing_price,
    living_area: property.living_area ?? null,
    rooms: property.rooms ?? null,
    monthly_fee: property.monthly_fee ?? null,
    construction_year: property.construction_year,
    days_on_market: property.days_on_market,
    property_type: property.property_type || "Lägenhet",
    municipality: property.municipality || null,
    // The dataset's area field is an ASCII slug (e.g. "bromma_alsten"); title-case
    // it here so the predictor's Area dropdown doesn't show a raw slug next to
    // properly-cased options. normalize_area_for_model re-derives the slug
    // server-side before scoring, so the display transform is cosmetic-only.
    area: property.area ? titleCaseArea(property.area) : null,
    floor: property.floor,
    elevator: property.elevator,
    balcony: property.balcony,
    latitude: property.latitude ?? null,
    longitude: property.longitude ?? null,
    source_url: property.url ?? sourceUrl,
  };
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as { url?: unknown };
    const url = typeof body.url === "string" ? body.url.trim() : "";

    if (!url) {
      return NextResponse.json({ error: "Missing required field: url" }, { status: 400 });
    }

    const validated = validateBooliUrl(url);
    if (!(validated instanceof URL)) {
      return NextResponse.json(
        { error: `Invalid Booli listing URL: ${validated.error}` },
        { status: 400 },
      );
    }

    const ref = listingIdentity(validated);
    if (!ref) {
      return NextResponse.json(
        {
          error: "Invalid Booli listing URL. Supported formats: /annons/123456, /bostad/123456",
        },
        { status: 400 },
      );
    }

    let data;
    try {
      data = await marketSource();
    } catch (loadErr) {
      console.error("Listing prefill: dataset load failed", loadErr);
      return NextResponse.json(
        { error: "Listing data is unavailable right now. Enter the details manually below." },
        { status: 503 },
      );
    }

    const candidates = data.filter((property) => property.listing_id === ref.id);
    // Never use recency to resolve an ambiguous URL namespace.
    const kinds = new Set(candidates.map(saleKind));
    const kind = ref.kind ?? (kinds.size === 1 ? saleKind(candidates[0]) : null);
    const match =
      kind &&
      candidates
        .filter((property) => saleKind(property) === kind)
        .sort((a, b) => (b.sold_date ?? "").localeCompare(a.sold_date ?? ""))[0];
    if (!match) {
      return NextResponse.json(
        {
          error:
            "We couldn’t verify this listing in the local data. Enter the details manually below.",
        },
        { status: 404 },
      );
    }

    return NextResponse.json(toPrefill(match, validated.toString()));
  } catch (err) {
    console.error("Listing fetch error", err);
    return NextResponse.json(
      { error: "Unexpected error while looking up listing data" },
      { status: 500 },
    );
  }
}
