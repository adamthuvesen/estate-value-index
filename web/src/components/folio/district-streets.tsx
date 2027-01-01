import type { Drawing } from "@/lib/geography/drawing";
import type { Point } from "@/lib/vasastan";
const path = (ring: Point[]) => "M" + ring.map((p) => p.join(",")).join("L");
export function DistrictStreets({ map, outline }: { map: Drawing; outline: string }) {
  const roads = map.roads.map((r) => path(r.line)).join("");
  return (
    <g pointerEvents="none">
      <defs>
        <filter id="shoreFade" x="-60%" width="220%" y="-60%" height="220%">
          <feGaussianBlur stdDeviation="25" />
        </filter>
        <mask id="context" maskUnits="userSpaceOnUse" x="0" y="0" width="1020" height="800">
          <path d={outline} fill="white" stroke="white" strokeWidth="32" filter="url(#shoreFade)" />
        </mask>
      </defs>
      <g mask="url(#context)">
        {map.parks.map((ring, i) => (
          <path key={i} d={path(ring) + "Z"} fill="#cddabe" />
        ))}
        {map.water.map((ring, i) => (
          <path key={i} d={path(ring) + "Z"} fill="#b9d4db" />
        ))}
        <path d={roads} fill="none" stroke="#cecabb" strokeWidth="7.5" strokeLinejoin="round" />
        <path d={roads} fill="none" stroke="#fffdf5" strokeWidth="6" strokeLinejoin="round" />
      </g>
    </g>
  );
}
export function DistrictLabels({ map, zoom }: { map: Drawing; zoom: number }) {
  const fontSize = Math.min(11, 18 / zoom);
  const taken = map.zones.map((z) => ({
    x: z.label[0],
    y: z.label[1],
    w: (z.name.length * 5) / zoom,
    h: 18 / zoom,
  }));
  for (const [name, x, y] of map.stations)
    taken.push({ x, y, w: (name.length * 3) / zoom, h: 26 / zoom });
  return (
    <g
      pointerEvents="none"
      fontSize={fontSize}
      fill="#44483c"
      stroke="#fffdf5"
      strokeWidth="2.7"
      paintOrder="stroke"
      textAnchor="middle"
    >
      {map.roads.map(({ name, line }, i) => {
        let best = 0,
          x = 0,
          y = 0,
          angle = 0;
        for (let n = 1; n < line.length; n++) {
          const [x0, y0] = line[n - 1],
            [x1, y1] = line[n],
            distance = Math.hypot(x1 - x0, y1 - y0);
          if (distance <= best) continue;
          best = distance;
          x = (x1 + x0) / 2;
          y = (y1 + y0) / 2;
          angle = (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI;
          if (angle > 90) angle -= 180;
          if (angle < -90) angle += 180;
        }
        const span = name.length * fontSize * 0.29;
        const w = Math.abs(Math.cos((angle * Math.PI) / 180)) * span + 5,
          h = Math.abs(Math.sin((angle * Math.PI) / 180)) * span + 5;
        if (
          !name ||
          best < span * 2 ||
          taken.some((t) => Math.abs(t.x - x) < w + t.w && Math.abs(t.y - y) < h + t.h)
        )
          return null;
        taken.push({ x, y, w, h });
        return (
          <text key={i} transform={`translate(${x} ${y}) rotate(${angle})`} y="-3">
            {name}
          </text>
        );
      })}
    </g>
  );
}
