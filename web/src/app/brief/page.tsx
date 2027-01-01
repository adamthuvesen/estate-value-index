import { notFound } from "next/navigation";
import { Brief } from "@/components/folio/brief";
import { hasLocalListings } from "@/lib/listing-source";
export const metadata = { title: "Buyer’s brief" };
export const dynamic = "force-dynamic";
export default function Page() {
  if (!hasLocalListings() || !process.env.EVI_TRACKER_FILE) notFound();
  return <Brief />;
}
