import { notFound } from "next/navigation";
import { Listings } from "@/components/folio/listings";
import { hasLocalListings } from "@/lib/listing-source";
export const metadata = { title: "Listings" };
export const dynamic = "force-dynamic";
export default function Page() {
  if (!hasLocalListings()) notFound();
  return <Listings />;
}
