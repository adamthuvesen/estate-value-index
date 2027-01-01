import type { Neighbourhood } from "./geography/types";
// EVI review geometry, not administrative boundaries. The same shared vertices
// supply the SVG, containment test and downloadable WGS84 review layer.
export const revision = "vasastan-01";
export const margin = 20;
export type Point = [number, number];
export const unitsPerMetre = 39200 / 111320;
export function project(longitude: number, latitude: number): Point {
  return [(longitude - 18.02) * 20000, (59.355 - latitude) * 39200];
}
export function lonLat([x, y]: Point): Point {
  return [18.02 + x / 20000, 59.355 - y / 39200];
}

type Zone = {
  id: string;
  name: string;
  color: string;
  label: Point;
  ring: Point[];
  note: string;
};
// Each outline is open here. Northern limit deliberately stops on the Stockholm side.
const stationsWest: Point = [240, 375],
  stationsEast: Point = [437, 223],
  vanadis: Point = [391, 391],
  tors: Point = [334, 495],
  erik: Point = [364, 495],
  eriksplan: Point = [320, 609],
  park: Point = [385, 590],
  rail: Point = [448, 681],
  dala: Point = [444, 366],
  dalaSouth: Point = [532, 560],
  svea: Point = [663, 343],
  cross: Point = [712, 429],
  east: Point = [876, 348],
  south: Point = [622, 702],
  hill: Point = [695, 610],
  frej: Point = [487, 426],
  north: Point = [466, 210];
export const zones: Zone[] = [
  {
    id: "birka",
    name: "Birkastan",
    label: [226, 546],
    color: "#cc7654",
    ring: [
      [97, 489],
      [160, 437],
      stationsWest,
      tors,
      erik,
      eriksplan,
      [304, 661],
      [235, 635],
      [160, 577],
      [105, 527],
    ],
    note: "Rörstrandsgatan and the blocks west of Sankt Eriksgatan. The north side follows Torsgatan down to Karlbergsvägen.",
  },
  {
    id: "atlas",
    name: "Atlasområdet",
    label: [369, 648],
    color: "#ba8ca5",
    ring: [eriksplan, park, rail, [381, 684], [304, 661]],
    note: "The narrow wedge below Sankt Eriksplan, between Torsgatan and the railway. The western tip ends at Sankt Eriksgatan.",
  },
  {
    id: "roda",
    name: "Röda Bergen",
    label: [322, 399],
    color: "#d5a53f",
    ring: [stationsWest, [325, 306], vanadis, erik, tors],
    note: "The triangle between Torsgatan, Norra Stationsgatan and Sankt Eriksgatan. Vanadisplan marks its eastern corner.",
  },
  {
    id: "haga",
    name: "Hagastaden",
    label: [325, 263],
    color: "#6da5ac",
    ring: [
      stationsWest,
      [242, 315],
      [260, 247],
      [339, 186],
      [408, 178],
      north,
      stationsEast,
      [325, 306],
    ],
    note: "The Stockholm side north of Norra Stationsgatan. The outer line towards Solna is provisional. Solna records are excluded.",
  },
  {
    id: "park",
    name: "Vasaparken",
    label: [444, 523],
    color: "#91a85f",
    ring: [vanadis, dala, frej, dalaSouth, [607, 715], [516, 709], rail, park, eriksplan, erik],
    note: "The park and surrounding blocks between Sankt Eriksgatan and Dalagatan. This draft includes the blocks south towards the railway.",
  },
  {
    id: "norr",
    name: "Norrtull",
    label: [495, 304],
    color: "#b48c65",
    ring: [[325, 306], stationsEast, north, [551, 180], [602, 220], svea, frej, dala, vanadis],
    note: "The blocks around Norrtullsgatan and Vanadisvägen, north of Frejgatan. Review the split with Odenplan at Frejgatan.",
  },
  {
    id: "oden",
    name: "Odenplan",
    label: [600, 451],
    color: "#439e8e",
    ring: [frej, svea, cross, hill, south, [607, 715], dalaSouth],
    note: "From Dalagatan to Sveavägen, south of Frejgatan. The proposed southern edge reaches the west side of Observatorielunden.",
  },
  {
    id: "sibir",
    name: "Sibirien",
    label: [745, 304],
    color: "#9a93c6",
    ring: [[602, 220], [659, 163], [722, 119], [754, 164], [813, 244], east, cross, svea],
    note: "East of Sveavägen, between the northern approach and Odengatan. The eastern edge approximates Birger Jarlsgatan.",
  },
  {
    id: "rad",
    name: "Rådmansgatan",
    label: [820, 455],
    color: "#df9869",
    ring: [cross, east, [904, 470], [928, 547], south, hill],
    note: "South of Odengatan towards Tegnérgatan. This working name covers both sides of Sveavägen. Review the southern limit with Norrmalm.",
  },
];
export function geoJson(items: Neighbourhood[] = zones, version = revision) {
  return {
    type: "FeatureCollection",
    name: version,
    features: items.map(({ id, name, ring }) => {
      const closed = [...ring, ring[0]].map(lonLat);
      return {
        type: "Feature",
        id,
        properties: { name, revision: version, status: "proposed" },
        geometry: { type: "Polygon", coordinates: [closed.reverse()] },
      };
    }),
  };
}
function distance([x, y]: Point, [a, b]: Point, [c, d]: Point) {
  const dx = c - a,
    dy = d - b;
  const t = Math.max(0, Math.min(1, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - a - dx * t, y - b - dy * t);
}
export function inspectPoint(point: Point, items: Neighbourhood[] = zones, scale = 1) {
  const [x, y] = point;
  let nearest = Infinity;
  const inside: Neighbourhood[] = [];
  for (const zone of items) {
    const ring = zone.ring;
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [a, b] = ring[i],
        [c, d] = ring[j];
      nearest = Math.min(nearest, distance(point, ring[i], ring[j]));
      if (b > y !== d > y && x < a + ((y - b) * (c - a)) / (d - b)) hit = !hit;
    }
    if (hit) inside.push(zone);
  }
  const metres = nearest / (unitsPerMetre * scale);
  return {
    zone: inside.length === 1 ? inside[0] : null,
    metres,
    edge: metres <= margin || inside.length > 1,
  };
}
