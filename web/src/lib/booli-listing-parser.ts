/**
 * Booli listing URL parsing and boolean coercion shared by the predictor's
 * fetch-listing and predict routes.
 * Boolean coercion matches `estate_value_index.ingestion.booli.normalization.to_bool`.
 */

import { validateBooliUrl } from "./booli-url";

export type ListingKind = "annons" | "bostad";
export type ListingIdentity = { kind: ListingKind | null; id: string };
const listingPath = /^\/(annons|bostad)\/(?:[^/]+\/)*?(\d+)\/?$/i;
const LISTING_ID_QUERY_KEYS = ["booliid", "listingid", "objectid", "id"];

const TRUTHY = new Set(["true", "t", "yes", "y", "1", "ja"]);
const FALSY = new Set(["false", "f", "no", "n", "0", "nej"]);

/** Align with Python `to_bool` / `_coerce_nullable_bool` truth table. */
export function coerceBool(value: unknown): boolean | null {
  if (value == null) {
    return null;
  }
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    if (value === 1) return true;
    if (value === 0) return false;
    return null;
  }
  if (typeof value === "string") {
    const token = value.trim().toLowerCase();
    if (TRUTHY.has(token)) return true;
    if (FALSY.has(token)) return false;
    return null;
  }
  return null;
}

// IDs are scoped to a URL namespace. A query-only link needs a unique match.
export function listingIdentity(parsed: URL): ListingIdentity | null {
  const match = parsed.pathname.match(listingPath);
  if (match) return { kind: match[1].toLowerCase() as ListingKind, id: match[2] };
  for (const key of LISTING_ID_QUERY_KEYS) {
    const id = parsed.searchParams.get(key);
    if (id && /^\d+$/.test(id)) {
      const prefix = parsed.pathname.split("/")[1].toLowerCase();
      return { id, kind: prefix === "annons" || prefix === "bostad" ? prefix : null };
    }
  }
  return null;
}

export function listingKind(raw: unknown, id: string): ListingKind | null {
  if (typeof raw !== "string") return null;
  const url = validateBooliUrl(raw);
  if (!(url instanceof URL)) return null;
  const ref = listingIdentity(url);
  return ref?.id === id ? ref.kind : null;
}

// Projected private sales retain only the namespace, public rows expose a URL.
export function saleKind(sale: {
  kind?: ListingKind | null;
  url: string | null;
  listing_id: string;
}) {
  return sale.kind ?? listingKind(sale.url, sale.listing_id);
}
