import { canonical, lookup, core } from "@/lib/geography";
import Link from "next/link";
import { analyse, filtersFor, innerCity, type Query, type View } from "@/lib/market";
import { marketSource } from "@/lib/market-source";
import { loadMixIndex } from "@/lib/mix-index-source";
import { Explore } from "./explore";

export async function MarketPage({
  view,
  query,
  area,
}: {
  view: View;
  query: Query;
  area?: string;
}) {
  const filters = filtersFor(query);
  if (view === "area" && area) {
    try {
      filters.area = decodeURIComponent(area);
    } catch {
      filters.area = area;
    }
  }
  if (view === "market" || view === "areas") filters.area = "";
  const source = await marketSource().catch(() => null);
  if (filters.area) {
    filters.area = canonical(filters.area);
    const match = lookup(filters.area);
    if (match) {
      if (!core.has(match.district.name) && filters.inner) {
        filters.inner = false;
        filters.mapped = true;
      }
    } else if (source && !source.some((row) => row.area === filters.area && innerCity(row))) {
      filters.inner = false;
      filters.mapped = false;
    }
  }
  const data = source
    ? analyse(source, view, filters, new Date().toISOString().slice(0, 10))
    : null;
  if (!data)
    return (
      <section className="quietEmpty">
        <h1>Sales unavailable</h1>
        <p>We couldn’t load the local sale history. You can still value a home.</p>
        <Link className="link" href="/predictor">
          Enter home details →
        </Link>
      </section>
    );
  if (view === "area" && !lookup(filters.area) && !data.areaKeys.includes(filters.area))
    return (
      <section className="quietEmpty">
        <h1>Area unavailable</h1>
        <p>This area has no sales in the available history.</p>
        <Link className="link" href="/areas">
          Browse areas →
        </Link>
      </section>
    );
  const mix =
    view === "market"
      ? await loadMixIndex(
          filters.inner ? "inner" : filters.mapped ? "mapped" : "all",
          filters.months,
          data.end,
        )
      : undefined;
  return <Explore view={view} data={data} mix={mix} />;
}
