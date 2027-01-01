import { acceptsLocalRequest, usesLocalRelease } from "@/lib/local-mode";
import { hasLocalListings, getListings } from "@/lib/listing-source";
import { loadBrief, previewRanges } from "@/lib/brief-source";
import { findListing, listingPage, initialQuery, isCriteria } from "@/lib/listings";
import { validateBooliUrl } from "@/lib/booli-url";
import { listingIdentity } from "@/lib/booli-listing-parser";

export const runtime = "nodejs";
const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
export async function POST(request: Request) {
  if (!hasLocalListings()) return reply({ error: "No listing snapshot configured." }, 404);
  if (!acceptsLocalRequest(request, true)) return reply({ error: "Local requests only." }, 403);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body))
    return reply({ error: "Invalid search." }, 400);
  try {
    const homes = await getListings();
    if (body.brief === true) {
      if (!process.env.EVI_TRACKER_FILE) return reply({ error: "Tracker unavailable." }, 404);
      return reply(await loadBrief(homes));
    }
    if (body.url) {
      const url = typeof body.url === "string" ? validateBooliUrl(body.url) : null;
      if (!(url instanceof URL)) return reply({ error: "Enter a Booli listing URL." }, 400);
      const ref = listingIdentity(url);
      return reply({ home: ref ? findListing(homes, ref) : null });
    }
    if (body.first) {
      const first =
        listingPage(homes, initialQuery).items[0] ??
        listingPage(homes, { ...initialQuery, scope: "all" }).items[0];
      return reply({ home: first });
    }
    const q = { ...initialQuery };
    if (body.criteria !== undefined) {
      if (!isCriteria(body.criteria)) return reply({ error: "Check the search ranges." }, 400);
      q.criteria = body.criteria;
    }
    for (const k of ["search", "area", "status"] as const)
      if (typeof body[k] === "string") q[k] = body[k].slice(0, 160);
    for (const k of ["lift", "balcony", "viewing"] as const) q[k] = body[k] === true;
    if (["profile", "unpriced", "all"].includes(body.scope)) q.scope = body.scope;
    if (["priority", "size", "fee", "price", "unit"].includes(body.order)) q.order = body.order;
    if (Number.isInteger(body.page)) q.page = body.page;
    const page = listingPage(homes, q);
    if (
      typeof body.previewAsOf === "string" &&
      usesLocalRelease() &&
      process.env.EVI_TRACKER_FILE
    ) {
      const brief = await loadBrief(homes).catch(() => null);
      if (brief) page.ranges = previewRanges(brief, page.items, body.previewAsOf);
    }
    return reply(page);
  } catch {
    return reply(
      {
        error:
          "The local listing snapshot is unavailable. Check the selected file and its checksum.",
      },
      503,
    );
  }
}
