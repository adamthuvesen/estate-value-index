import { MarketPage } from "@/components/folio/market-page";
import type { Query } from "@/lib/market";
export const metadata = { title: "Area report" };
export const dynamic = "force-dynamic";
export default async function Page({
  searchParams,
  params,
}: {
  searchParams: Promise<Query>;
  params: Promise<{ slug: string }>;
}) {
  return <MarketPage view="area" query={await searchParams} area={(await params).slug} />;
}
