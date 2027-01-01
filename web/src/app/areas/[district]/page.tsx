import { atlas, core } from "@/lib/geography";
import { notFound } from "next/navigation";
import { filtersFor, marketUrl, type Query } from "@/lib/market";
import { marketSource, folioEdition } from "@/lib/market-source";
import { getListings, hasLocalListings } from "@/lib/listing-source";
import { reviewSales, reviewListings } from "@/lib/geography/review";
import { BoundaryReview } from "@/components/folio/boundary-review";
import "./preview.css";

type Params = { params: Promise<{ district: string }> };
export async function generateMetadata({ params }: Params) {
  const { district } = await params;
  return { title: (atlas.find((m) => m.id === district)?.name ?? "District") + " neighbourhoods" };
}
export const dynamic = "force-dynamic";
export default async function Page({
  searchParams,
  params,
}: Params & { searchParams: Promise<Query> }) {
  const { district } = await params;
  const map = atlas.find((d) => d.id === district);
  if (!map) notFound();
  const filters = filtersFor(await searchParams);
  if (!core.has(map.name) && filters.inner) {
    filters.inner = false;
    filters.mapped = true;
  }
  const [sales, listings, edition] = await Promise.all([
    marketSource()
      .then((rows) => reviewSales(rows, filters, new Date().toISOString().slice(0, 10), map))
      .catch(() => null),
    hasLocalListings()
      ? getListings()
          .then((rows) => reviewListings(rows, map))
          .catch(() => null)
      : null,
    folioEdition().catch(() => null),
  ]);
  return (
    <BoundaryReview
      key={map.id + filters.area}
      mapId={map.id}
      back={marketUrl("/areas", filters)}
      sales={sales}
      listings={listings}
      filters={filters}
      synthetic={edition?.synthetic ?? false}
    />
  );
}
