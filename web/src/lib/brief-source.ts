import { absoluteRange } from "./estimate-range";
import { usesLocalRelease } from "./local-mode";
import { localRelease } from "./local-release";
import { readFile } from "node:fs/promises";
import { collidingIds, type Listing } from "./listings";
import type { BriefData, Forecast, Stats, TrackedHome } from "./buyer";

function requireData(ok: unknown): asserts ok {
  if (!ok) throw Error("Tracker data unavailable or inconsistent");
}
function object(v: unknown): Record<string, unknown> {
  requireData(v && typeof v === "object" && !Array.isArray(v));
  return v as Record<string, unknown>;
}
function amount(v: unknown) {
  requireData(typeof v === "number" && Number.isFinite(v) && v > 0);
  return v;
}
function date(v: unknown) {
  requireData(typeof v === "string" && Number.isFinite(Date.parse(v)));
  return v;
}
function count(v: unknown) {
  requireData(typeof v === "number" && Number.isSafeInteger(v) && v >= 0);
  return v;
}
function stats(v: unknown): Stats {
  const x = object(v),
    n = count(x.n);
  function error(y: unknown) {
    if (n === 0 && y === null) return null;
    requireData(typeof y === "number" && Number.isFinite(y) && y >= 0 && n > 0);
    return y;
  }
  return {
    n,
    mae: error(x.mae),
    referenceMae: error(x.referenceMae),
    candidateMae: error(x.candidateMae),
    high: count(x.high),
  };
}
function point(v: unknown): Forecast {
  const p = object(v);
  requireData(p.primary === "candidate" || p.primary === "reference");
  requireData(
    typeof p.confidence === "string" &&
      ["high", "medium", "low", "unavailable"].includes(p.confidence),
  );
  const lower = amount(p.lower),
    upper = amount(p.upper);
  requireData(upper > lower);
  return {
    asOf: p.asOf == null ? undefined : date(p.asOf),
    price: amount(p.price),
    lower,
    upper,
    primary: p.primary,
    confidence: p.confidence,
  };
}
export function readBrief(
  raw: unknown,
  listings: Listing[],
  hash: string,
  components: unknown,
): BriefData {
  const x = object(raw),
    current = object(x.listings),
    summary = object(x.summary),
    profile = object(summary.profile);
  const pinned = Object.entries(object(components)),
    versions = object(x.components);
  requireData(
    x.version === 1 &&
      x.recipe === "neighbourhood-v2" &&
      x.snapshotSha256 === hash &&
      pinned.length > 0 &&
      pinned.every(([key, value]) => versions[key] === value) &&
      pinned.length === Object.keys(versions).length,
  );
  const homes: TrackedHome[] = [];
  const collisions = collidingIds(listings);
  for (const home of listings) {
    requireData(home.date === x.snapshotDate);
    const id = home.input.listing_id;
    requireData(!collisions.has(id) || !Object.hasOwn(current, id));
    const v = current[home.url] ?? current[id];
    if (!v) continue;
    const entry = object(v);
    const ask = home.input.listing_price ? Number(home.input.listing_price) : null;
    requireData(ask === entry.ask && (ask != null || entry.listed == null));
    homes.push({
      home,
      ask,
      firstSeen: date(entry.firstSeen),
      firstAsk: entry.firstAsk == null ? null : amount(entry.firstAsk),
      independent: point(entry.independent),
      listed: ask == null ? null : point(entry.listed),
    });
  }
  requireData(homes.length === summary.active && homes.length === Object.keys(current).length);
  return {
    homes,
    snapshotDate: date(x.snapshotDate),
    capturedAt: date(x.capturedAt),
    summary: {
      active: homes.length,
      priced: count(summary.priced),
      profileGap: stats(summary.profileGap),
      profileOther: stats(summary.profileOther),
      tracked: count(summary.tracked),
      settled: count(summary.settled),
      excluded: count(summary.excluded),
      pending: count(summary.pending),
      independent: stats(summary.independent),
      listed: stats(summary.listed),
      profile: { independent: stats(profile.independent), listed: stats(profile.listed) },
    },
  };
}
export async function loadBrief(homes: Listing[]) {
  const {
    EVI_TRACKER_FILE: file,
    EVI_COMPONENT_FILE: manifest,
    FOLIO_LISTINGS_SHA256: hash,
  } = process.env;
  requireData(file && hash);
  if (usesLocalRelease()) {
    const pins = await localRelease();
    return readBrief(JSON.parse(await readFile(file, "utf8")), homes, hash, pins.component_sha256);
  }
  requireData(manifest);
  const [data, components] = await Promise.all([
    readFile(file, "utf8"),
    readFile(manifest, "utf8"),
  ]);
  return readBrief(JSON.parse(data), homes, hash, JSON.parse(components));
}

// Only reuse independent forecasts for the valuation date already verified by the open report.
// A missing forecast falls through to the normal live scorer. Never substitute a listed price.
export function previewRanges(brief: BriefData, rows: Listing[], asOf: string) {
  const visible = new Set(rows.map((home) => home.url));
  return Object.fromEntries(
    brief.homes
      .filter(({ home, independent }) => visible.has(home.url) && independent.asOf === asOf)
      .map(({ home, independent }) => [home.url, absoluteRange(independent.price, independent)]),
  );
}
