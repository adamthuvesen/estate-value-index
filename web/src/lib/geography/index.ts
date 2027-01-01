import { region } from "./region";
import { soderort } from "./soderort";
import { north } from "./north";
import { inspectPoint, margin, project, unitsPerMetre, zones, type Point } from "../vasastan";
import { east } from "./east";
import { west } from "./west";
import { south } from "./south";
import type { DistrictMap, Neighbourhood } from "./types";

export const vasastan: DistrictMap = {
  id: "vasastan",
  name: "Vasastan",
  aliases: ["Vasastaden"],
  roads: [],
  stations: [
    ["S:t Eriksplan", 333, 600],
    ["Odenplan", 596, 490],
    ["Rådmansgatan", 771, 541],
  ],
  zones: zones.map((z) => ({
    ...z,
    aliases: z.id === "atlas" ? ["Atlas"] : z.id === "roda" ? ["Rödabergen"] : [],
  })),
};
export const atlas = [vasastan, ...west, ...south, ...east, ...north, ...soderort, ...region];
export const core = new Set([
  "Vasastan",
  "Södermalm",
  "Kungsholmen",
  "Norrmalm",
  "Östermalm",
  "Gärdet",
]);
export const maps = new Map(atlas.map((d) => [d.name, d]));
export const zoneKey = (district: string, zone: string) => district + " · " + zone;
export function bounds(points: Point[]) {
  const x = points.map((p) => p[0]),
    y = points.map((p) => p[1]);
  return {
    left: Math.min(...x),
    right: Math.max(...x),
    top: Math.min(...y),
    bottom: Math.max(...y),
  };
}
const index = atlas.map((d) => ({ d, ...bounds(d.zones.flatMap((z) => z.ring)) }));
const clean = (v: string) =>
  v
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/^stockholm /, "");
type Match = { district: DistrictMap; zone?: Neighbourhood };
// Report keys must survive a round trip even when a broker alias uses the same words.
const exact = new Map<string, Match>();
const names = new Map<string, Match | null>();
function register(key: string, district: DistrictMap, zone?: Neighbourhood) {
  const k = clean(key),
    prior = names.get(k);
  if (prior === null || (prior && prior.district !== district)) names.set(k, null);
  else if (prior && prior.zone !== zone) names.set(k, { district });
  else names.set(k, { district, zone });
}
for (const d of atlas) {
  exact.set(d.name, { district: d });
  const parents = [d.name, ...(d.aliases ?? [])];
  for (const p of parents) register(p, d);
  for (const z of d.zones) {
    exact.set(zoneKey(d.name, z.name), { district: d, zone: z });
    for (const name of [z.name, ...(z.aliases ?? [])]) {
      register(name, d, ["haga", "rad"].includes(z.id) ? undefined : z);
      for (const p of parents) {
        register(p + " " + name, d, z);
        register(name + " " + p, d, z);
      }
    }
  }
}
export function lookup(label: string) {
  const match = exact.get(label);
  if (match) return match;
  const key = clean(label);
  if (key === "enskede arsta vantor") return null;
  if (/\bmaria\b/.test(key) && key.includes("gamla stan")) return null;
  if (names.has(key)) return names.get(key);
  // A compound label spanning districts needs a location to disambiguate.
  const found = atlas.filter((d) => (" " + key + " ").includes(" " + clean(d.name) + " "));
  return found.length === 1 ? { district: found[0], zone: undefined } : null;
}
export function canonical(key: string) {
  const m = lookup(key);
  return m ? (m.zone ? zoneKey(m.district.name, m.zone.name) : m.district.name) : key;
}
export type HomeLocation = {
  area: string;
  municipality?: string | null;
  latitude?: string | number | null;
  longitude?: string | number | null;
};
type Place = {
  district: string;
  key: string;
  id?: string;
  source: "point" | "edge" | "label" | "outside" | "missing" | "unmapped";
};
function place(d: DistrictMap, z: Neighbourhood | undefined, source: Place["source"]): Place {
  return { district: d.name, key: z ? zoneKey(d.name, z.name) : d.name, id: z?.id, source };
}
const cache = new WeakMap<HomeLocation, Place>();
export function locate(home: HomeLocation): Place {
  const saved = cache.get(home);
  if (saved) return saved;
  const result = resolve(home);
  // Only snapshot rows use the cache. Edited form inputs must be evaluated afresh.
  if ("sold_date" in home) cache.set(home, result);
  return result;
}
function resolve(home: HomeLocation): Place {
  const unmatched: Place = { district: home.area, key: home.area, source: "unmapped" };
  const municipality = home.municipality?.trim().toLowerCase();
  if (!municipality) return unmatched;
  const outer = region.find((m) => m.municipality?.toLowerCase() === municipality);
  if (municipality !== "stockholm" && !outer) return unmatched;
  const fallbackFor = () => {
    const m = lookup(home.area);
    return m && (m.district.municipality ?? "Stockholm").toLowerCase() === municipality
      ? m
      : outer
        ? { district: outer, zone: undefined }
        : null;
  };
  const lat = Number(home.latitude),
    lon = Number(home.longitude);
  const valid = lat >= 59.1 && lat <= 59.6 && lon >= 17.5 && lon <= 18.5;
  if (valid) {
    const pt = project(lon, lat),
      [x, y] = pt;
    const pad = unitsPerMetre * margin;
    const near: DistrictMap[] = [];
    for (const { d, left, right, top, bottom } of index) {
      if ((d.municipality ?? "Stockholm").toLowerCase() !== municipality) continue;
      if (x < left - pad || x > right + pad || y < top - pad || y > bottom + pad) continue;
      const hit = inspectPoint(pt, d.zones);
      if (hit.zone) return hit.edge ? place(d, undefined, "edge") : place(d, hit.zone, "point");
      if (hit.edge) near.push(d);
    }
    const fallback = fallbackFor();
    if (fallback)
      return place(
        fallback.district,
        undefined,
        near.includes(fallback.district) ? "edge" : "outside",
      );
    return unmatched;
  }
  const fallback = fallbackFor();
  if (!fallback) return unmatched;
  const ambiguous = /\b(katarina|hogalid|maria|sofia|city|radmansgatan|hagastaden)\b/.test(
    clean(home.area),
  );
  return !ambiguous && fallback.zone
    ? place(fallback.district, fallback.zone, "label")
    : place(fallback.district, undefined, "missing");
}
export function areaMatches(home: HomeLocation, key: string) {
  const p = locate(home);
  return p.district === key || p.key === key;
}
