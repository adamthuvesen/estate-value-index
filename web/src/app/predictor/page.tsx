import { Entry } from "@/components/folio/homes";
export const metadata = { title: "Home details" };
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ area?: string; municipality?: string }>;
}) {
  const q = await searchParams;
  return (
    <Entry
      area={typeof q.area === "string" ? q.area.slice(0, 160) : ""}
      municipality={typeof q.municipality === "string" ? q.municipality.slice(0, 120) : ""}
    />
  );
}
