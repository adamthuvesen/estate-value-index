import { bounds, vasastan } from "./index";
import type { DistrictMap } from "./types";
import { inspectPoint, type Point } from "../vasastan";
const colours = [
  "#cc7654",
  "#439e8e",
  "#d5a53f",
  "#9a93c6",
  "#91a85f",
  "#ba8ca5",
  "#6da5ac",
  "#b48c65",
  "#df9869",
  "#7696be",
  "#b87779",
  "#70a27a",
];
export function drawing(d: DistrictMap) {
  const { left, right, top, bottom } = bounds(d.zones.flatMap((z) => z.ring));
  const scale = d === vasastan ? 1 : Math.min(825 / (right - left), 554 / (bottom - top));
  const cx = d === vasastan ? 510 : (right + left) / 2,
    cy = d === vasastan ? 420 : (bottom + top) / 2;
  const toCanvas = ([x, y]: Point): Point => [(x - cx) * scale + 510, (y - cy) * scale + 420];
  const toWorld = ([x, y]: Point): Point => [(x - 510) / scale + cx, (y - 420) / scale + cy];
  const zones = d.zones.map((z, i) => ({
    ...z,
    label: toCanvas(z.label),
    ring: z.ring.map(toCanvas),
    color: z.color ?? colours[i % colours.length],
  }));
  const lines = (rows?: Point[][]) => rows?.map((r) => r.map(toCanvas)) ?? [];
  const roads = d.roads.map(([name, pts]) => ({ name, line: pts.map(toCanvas) }));
  const stations = (d.stations ?? []).map(([name, x, y]): [string, number, number] => [
    name,
    ...toCanvas([x, y]),
  ]);
  return {
    zones,
    stations,
    roads,
    water: lines(d.water),
    parks: lines(d.parks),
    scale,
    toCanvas,
    toWorld,
    hit: (p: Point) => inspectPoint(p, zones, scale),
  };
}
export type Drawing = ReturnType<typeof drawing>;
