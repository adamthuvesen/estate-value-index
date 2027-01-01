import { MarketPage } from "@/components/folio/market-page";
import type { Query } from "@/lib/market";
export const metadata = { title: "Areas" };
export const dynamic = "force-dynamic";
export default async function Page({ searchParams }: { searchParams: Promise<Query> }) {
  return <MarketPage view="areas" query={await searchParams} />;
}
