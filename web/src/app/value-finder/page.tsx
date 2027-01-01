import { MarketPage } from "@/components/folio/market-page";
import type { Query } from "@/lib/market";
export const metadata = { title: "Sales" };
export const dynamic = "force-dynamic";
export default async function Page({ searchParams }: { searchParams: Promise<Query> }) {
  return <MarketPage view="sales" query={await searchParams} />;
}
