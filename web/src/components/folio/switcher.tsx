import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { listingPageSize, type ListingPage, type ListingQuery } from "@/lib/listings";
import { fetchListings, listingKey, reportFor } from "./model";
import { useWorkspace } from "./session";
import { IconButton } from "./ui";

// Keep the report bound to the exact filtered list the buyer is working from.
export function ReportSwitcher() {
  const { query, setQuery, open, report } = useWorkspace();
  const [loaded, setLoaded] = useState<{ query: ListingQuery; page: ListingPage }>();
  const [busy, mark] = useState(false);
  const [failed, fail] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    const request = new AbortController();
    void fetchListings<ListingPage>(query, request.signal)
      .then((page) => {
        if (!request.signal.aborted) setLoaded({ query, page });
      })
      .catch(() => {
        if (!request.signal.aborted) fail(true);
      });
    return () => {
      request.abort();
      active.current?.abort();
    };
  }, [query]);
  const page = loaded?.query === query ? loaded.page : undefined;
  const at = page?.items.findIndex((h) => listingKey(h) === report.key) ?? -1;
  if (!page || at < 0)
    return (
      <Link className="backToList" href="/listings">
        Listings
      </Link>
    );
  const index = (page.page - 1) * listingPageSize + at;
  async function move(to: number, current: ListingPage) {
    const controller = new AbortController();
    active.current = controller;
    mark(true);
    fail(false);
    const nextQuery = { ...query, page: Math.floor(to / listingPageSize) + 1 };
    try {
      const next =
        nextQuery.page === current.page
          ? current
          : await fetchListings<ListingPage>(nextQuery, controller.signal);
      const home = next.items[to % listingPageSize];
      if (!home) throw Error();
      const full = await reportFor(home, controller.signal);
      if (controller.signal.aborted) return;
      if (nextQuery.page !== current.page) setQuery(nextQuery);
      open(full);
    } catch {
      if (!controller.signal.aborted) fail(true);
    } finally {
      if (!controller.signal.aborted) mark(false);
    }
  }
  return (
    <div className="reportSwitcher">
      <IconButton
        label="Previous listing"
        icon="left"
        disabled={!index || busy}
        onClick={() => void move(index - 1, page)}
      />
      <Link href="/listings" aria-label="Return to filtered listings" aria-live="polite">
        {busy ? "Opening…" : failed ? "Listings" : index + 1 + " / " + page.total}
      </Link>
      <IconButton
        label="Next listing"
        icon="right"
        disabled={index >= page.total - 1 || busy}
        onClick={() => void move(index + 1, page)}
      />
    </div>
  );
}
