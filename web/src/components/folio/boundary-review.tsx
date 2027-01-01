"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { atlas, zoneKey, vasastan } from "@/lib/geography";
import { drawing } from "@/lib/geography/drawing";
import { areaPath, marketUrl } from "@/lib/market";
import { DistrictStreets, DistrictLabels } from "./district-streets";
import { useMemo, useRef, useState, type PointerEvent } from "react";
import { geoJson, lonLat, margin, project, unitsPerMetre, type Point } from "@/lib/vasastan";
import type { reviewSales, reviewListings } from "@/lib/geography/review";
import type { Filters } from "@/lib/market";
import { Icon, IconButton } from "./ui";
import { dateLabel } from "./model";
import { Streets, StreetNames } from "./vasastan-streets";

type Props = {
  mapId: string;
  back: string;
  sales: ReturnType<typeof reviewSales>;
  listings: ReturnType<typeof reviewListings> | null;
  filters: Filters;
  synthetic: boolean;
};
const centre: Point = [510, 420];
function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(n, max));
}
function camera(focus: Point, zoom: number) {
  const z = clamp(zoom, 1, 4),
    w = 1000 / z,
    h = 700 / z;
  return {
    z,
    w,
    h,
    x: clamp(focus[0] - w / 2, 10, 1010 - w),
    y: clamp(focus[1] - h / 2, 70, 770 - h),
  };
}
export function BoundaryReview({ mapId, sales, listings, filters, back, synthetic }: Props) {
  const router = useRouter();
  const district = atlas.find((d) => d.id === mapId)!;
  const map = useMemo(() => drawing(district), [district]);
  const { zones, stations, hit: inspectPoint } = map;
  const revision = mapId + "-01";
  const geoFile = useMemo(
    () =>
      "data:application/geo+json;charset=utf-8," +
      encodeURIComponent(JSON.stringify(geoJson(district.zones, revision), null, 2)),
    [district, revision],
  );
  const rings = zones.map((z) => "M" + z.ring.map((p) => p.join(",")).join("L") + "Z");
  const outline = rings.join("");
  const order = zones
    .map((_, i) => i)
    .sort((a, b) => zones[a].name.localeCompare(zones[b].name, "sv"));
  function viewFor(i: number) {
    if (i < 0) return camera(centre, 1);
    const zone = zones[i];
    const xs = zone.ring.map((p) => p[0]),
      ys = zone.ring.map((p) => p[1]);
    const l = Math.min(...xs),
      r = Math.max(...xs),
      t = Math.min(...ys),
      b = Math.max(...ys);
    return camera([(l + r) / 2, (t + b) / 2], Math.min(3.5, 790 / (r - l), 550 / (b - t)));
  }
  const initial = zones.findIndex((z) => zoneKey(district.name, z.name) === filters.area);
  const [view, setView] = useState(() => viewFor(initial));
  const [selected, select] = useState(initial);
  const [hover, highlight] = useState(-1);
  const [pin, place] = useState<Point | null>(null);
  const [edges, drawEdges] = useState(false);
  const drag = useRef<{ start: Point; view: typeof view; moving: boolean; id: number } | null>(
    null,
  );
  const active = hover < 0 ? selected : hover;
  const sample = pin ? inspectPoint(pin) : null;
  const detail = view.z > 1.15;
  // Reserve the neighbourhood label first. Show minor landmarks as space opens up.
  const labelScale = 1 / Math.pow(view.z, 0.75);
  const compact = zones.length > 12 && !detail;
  const stationFits = (x: number, y: number, width: number) =>
    !zones.some(
      (z) =>
        Math.abs(x - z.label[0]) <
          (compact ? 24 : z.name.length * 6) * labelScale + width / view.z &&
        Math.abs(y - z.label[1]) < 22 * labelScale + 10 / view.z,
    );
  const panel = useRef<HTMLDivElement>(null);
  const [problem, setProblem] = useState(false);
  function showPoint(xy: Point) {
    const hit = inspectPoint(xy);
    place(xy);
    select(hit.edge ? -1 : zones.findIndex((z) => z === hit.zone));
    highlight(-1);
    setProblem(false);
  }
  function revealMap() {
    if (panel.current && panel.current.getBoundingClientRect().top < 0)
      panel.current.scrollIntoView({ block: "start" });
  }
  function focus(i: number) {
    select(i);
    place(null);
    highlight(-1);
    setView(viewFor(i));
  }
  function zoom(factor: number) {
    setView(camera([view.x + view.w / 2, view.y + view.h / 2], view.z * factor));
  }
  function point(e: PointerEvent<SVGSVGElement>): Point {
    const { x, y } = new DOMPoint(e.clientX, e.clientY).matrixTransform(
      e.currentTarget.getScreenCTM()!.inverse(),
    );
    return [x, y];
  }
  function move(e: PointerEvent<SVGSVGElement>) {
    const d = drag.current;
    if (!d) {
      if (e.pointerType === "mouse") {
        const target = inspectPoint(point(e)).zone;
        highlight(zones.findIndex((z) => z === target));
      }
      return;
    }
    if (d.id !== e.pointerId) return;
    const dx = e.clientX - d.start[0],
      dy = e.clientY - d.start[1];
    if (Math.hypot(dx, dy) > 5) d.moving = true;
    if (!d.moving) return;
    const v = d.view,
      ratio = v.w / e.currentTarget.getBoundingClientRect().width;
    setView(camera([v.x + v.w / 2 - dx * ratio, v.y + v.h / 2 - dy * ratio], v.z));
  }
  const scale =
    [10, 20, 50, 100, 200, 250, 500, 1000, 2000, 5000].find(
      (v) => v * map.scale * unitsPerMetre * view.z >= 75,
    ) ?? 5000;
  const profile =
    filters.profile === "all"
      ? "All apartments"
      : filters.profile === "fit"
        ? "Buyer profile"
        : "Buyer profile · 6–9 M";
  return (
    <article className="boundary">
      <div className="reviewHead">
        <div>
          <Link className="eyebrow" href={back}>
            <Icon name="back" size={14} /> Areas
          </Link>
          <h1>{district.name}</h1>
          <Link className="link" href={marketUrl(areaPath(district.name), filters)}>
            District report <Icon name="arrow" size={15} />
          </Link>
        </div>
        <div>
          <label className="pick atlasPicker">
            <Icon name="map" />
            <select
              aria-label="District map"
              value={mapId}
              onChange={(e) => router.push(marketUrl("/areas/" + e.target.value, filters))}
            >
              {[...atlas]
                .sort((a, b) => a.name.localeCompare(b.name, "sv"))
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
            </select>
          </label>
          <p>
            {zones.length} {zones.length === 1 ? "mapped neighbourhood" : "mapped neighbourhoods"}.
            Choose a name to zoom in or tap to test a location.
          </p>
        </div>
      </div>
      <div className="atlasGrid">
        <div>
          <div className="draftMap" ref={panel}>
            <svg
              className="pilotSvg"
              data-dense={zones.length > 12}
              data-detail={detail}
              viewBox={[view.x, view.y, view.w, view.h].join(" ")}
              aria-label={district.name + " neighbourhoods. Use the list to explore."}
              role="img"
              style={{
                touchAction: detail ? "none" : "pan-y",
                cursor: detail ? "grab" : "crosshair",
              }}
              onPointerDown={(e) => {
                if (!e.isPrimary || e.button !== 0) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                highlight(-1);
                drag.current = {
                  start: [e.clientX, e.clientY],
                  view,
                  moving: false,
                  id: e.pointerId,
                };
              }}
              onPointerMove={move}
              onPointerCancel={() => {
                drag.current = null;
              }}
              onPointerLeave={() => highlight(-1)}
              onPointerUp={(e) => {
                const d = drag.current;
                if (!d || d.id !== e.pointerId) return;
                drag.current = null;
                if (!d.moving) {
                  showPoint(point(e));
                }
              }}
            >
              {district === vasastan ? (
                <Streets />
              ) : (
                <DistrictStreets map={map} outline={outline} />
              )}
              {zones.map((z, i) => (
                <path
                  key={z.id}
                  d={rings[i]}
                  fill={z.color}
                  fillOpacity={i === active ? 0.68 : active === -1 ? 0.39 : 0.18}
                  className="wash"
                />
              ))}
              {edges && (
                <path
                  d={outline}
                  fill="none"
                  stroke="#a74924"
                  opacity=".36"
                  strokeWidth={2 * unitsPerMetre * margin * map.scale}
                  strokeLinejoin="round"
                />
              )}
              <path
                d={outline}
                fill="none"
                stroke="#41473f"
                strokeWidth={1.45 / Math.sqrt(view.z)}
                strokeLinejoin="round"
              />
              {active >= 0 && (
                <path
                  d={rings[active]}
                  fill="none"
                  stroke="#251e17"
                  strokeWidth={3 / view.z}
                  strokeLinejoin="round"
                />
              )}
              {detail &&
                (district === vasastan ? (
                  <StreetNames zoom={view.z} />
                ) : (
                  <DistrictLabels zoom={view.z} map={map} />
                ))}
              <g textAnchor="middle" pointerEvents="none">
                {zones.map((z, i) => (
                  <g key={z.id} transform={`translate(${z.label.join(" ")}) scale(${labelScale})`}>
                    <text
                      className="placeName"
                      y="6"
                      fontSize={z.id === "atlas" ? 17 : z.id === "roda" ? 19 : 22}
                      fontWeight={active === i ? 700 : 500}
                    >
                      {z.name}
                    </text>
                    <text className="placeCode" y="-10">
                      {String(order.indexOf(i) + 1).padStart(2, "0")}
                    </text>
                  </g>
                ))}
                {stations.map(
                  ([name, x, y]) =>
                    stationFits(x, y, 10) && (
                      <g key={name} transform={`translate(${x} ${y}) scale(${1 / view.z})`}>
                        <circle r="8" fill="#35516a" stroke="#fff" strokeWidth="1.5" />
                        <text y="4" fill="white" fontWeight="bold" fontSize="11">
                          T
                        </text>
                        {detail && stationFits(x, y + 20 / view.z, name.length * 3) && (
                          <text
                            y="22"
                            fontSize="11"
                            fill="#294158"
                            stroke="#fffdf5"
                            paintOrder="stroke"
                            strokeWidth="3"
                          >
                            {name}
                          </text>
                        )}
                      </g>
                    ),
                )}
              </g>
              {pin && (
                <g transform={`translate(${pin.join(" ")}) scale(${1 / view.z})`}>
                  <circle r="10" stroke="white" strokeWidth="3" fill="#90371c" />
                  <circle r="3" fill="white" />
                </g>
              )}
            </svg>
            <div className="compass" aria-hidden="true">
              N
              <svg width="16" height="23" viewBox="0 0 16 23">
                <path d="M8 1L15 21L8 16L1 21Z" stroke="currentColor" fill="none" />
                <path d="M8 1L8 16L1 21Z" fill="currentColor" />
              </svg>
            </div>
            <div className="mapTools">
              <IconButton
                label="Zoom in"
                icon="plus"
                onClick={() => zoom(1.6)}
                disabled={view.z >= 4}
              />
              <IconButton
                label="Zoom out"
                icon="minus"
                onClick={() => zoom(1 / 1.6)}
                disabled={view.z <= 1}
              />
              <IconButton
                label={"Show all " + district.name}
                icon="locate"
                onClick={() => focus(-1)}
              />
            </div>
            <div
              className="mapScale"
              style={{ width: (scale * unitsPerMetre * view.z * map.scale) / 10 + "%" }}
            >
              {scale} m
            </div>
          </div>
          <div className="mapStatus">
            <button aria-pressed={edges} onClick={() => drawEdges(!edges)}>
              <Icon name={edges ? "check" : "layers"} />
              {margin} m review band
            </button>
            <button
              onClick={() => {
                focus(-1);
                drawEdges(false);
                setProblem(false);
              }}
            >
              Reset map <Icon name="locate" size={15} />
            </button>
          </div>
          <div className="inspect" aria-live="polite">
            {pin && sample ? (
              <>
                <b>
                  {sample.edge
                    ? "Boundary review"
                    : (sample.zone?.name ?? "Outside the mapped area")}
                </b>{" "}
                {sample.edge
                  ? "· No assignment within 20 m of a line."
                  : "· About " + Math.round(sample.metres) + " m from the nearest line."}
                <small>
                  {lonLat(map.toWorld(pin))
                    .reverse()
                    .map((v) => v.toFixed(5))
                    .join(", ")}{" "}
                  · Test point only
                </small>
              </>
            ) : selected >= 0 ? (
              <>
                <b>{zones[selected].name}</b> · {zones[selected].note}
              </>
            ) : (
              <>
                EVI’s neighbourhoods are approximate. Streets and landmarks are drawn for
                orientation. Shaded areas show map coverage.
              </>
            )}
            {selected >= 0 && (
              <Link
                className="link zoneVisit"
                href={marketUrl(areaPath(zoneKey(district.name, zones[selected].name)), filters)}
              >
                Open neighbourhood report <Icon name="arrow" size={14} />
              </Link>
            )}
          </div>
        </div>
        <section className="pilotIndex">
          <div className="pilotRow">
            <span>Neighbourhood</span>
            <span>Sales</span>
            <span>Listings</span>
          </div>
          {order.map((i, n) => {
            const z = zones[i];
            return (
              <button
                key={z.id}
                className="pilotRow"
                aria-pressed={selected === i}
                data-active={active === i}
                onMouseEnter={() => highlight(i)}
                onMouseLeave={() => highlight(-1)}
                onClick={() => {
                  focus(i === selected && !pin ? -1 : i);
                  revealMap();
                }}
              >
                <span>
                  <i style={{ background: z.color }}>{String(n + 1).padStart(2, "0")}</i>
                  {z.name}
                </span>
                <span>{sales?.counts[z.id] ?? "—"}</span>
                <span>{listings?.counts[z.id] ?? "—"}</span>
              </button>
            );
          })}
          <div className="pilotRow">
            <span>District only</span>
            <span>{sales ? sales.total - sales.assigned : "—"}</span>
            <span>{listings ? listings.total - listings.assigned : "—"}</span>
          </div>
          <div className="pilotRow assigned">
            <span>District total</span>
            <span>{sales?.total ?? "—"}</span>
            <span>{listings?.total ?? "—"}</span>
          </div>
          <button
            className="pilotRow held"
            aria-pressed={edges}
            onClick={() => {
              drawEdges(!edges);
              revealMap();
            }}
          >
            <span>
              <Icon name="layers" size={15} />
              Of which near a line
            </span>
            <span>{sales?.edge ?? "—"}</span>
            <span>{listings?.edge ?? "—"}</span>
          </button>
          <small>
            {synthetic ? "Synthetic data · " : ""}
            {sales
              ? `${profile}${filters.rooms ? " · " + filters.rooms + " rooms" : ""} · ${filters.months} months to ${dateLabel(sales.end)}.`
              : "Sales unavailable."}{" "}
            {listings?.date
              ? "All listings in the " + dateLabel(listings.date) + " snapshot."
              : "Listings unavailable."}
          </small>
        </section>
      </div>
      <details className="reviewMethod">
        <summary>Test coordinates</summary>
        <form
          className="testPoint"
          onSubmit={(event) => {
            event.preventDefault();
            const values = new FormData(event.currentTarget);
            const xy = map.toCanvas(
              project(Number(values.get("longitude")), Number(values.get("latitude"))),
            );
            if (
              !Number.isFinite(xy[0] + xy[1]) ||
              xy[0] < 10 ||
              xy[0] > 1010 ||
              xy[1] < 70 ||
              xy[1] > 770
            ) {
              setProblem(true);
              return;
            }
            showPoint(xy);
            setView(camera(xy, 2.4));
            revealMap();
          }}
        >
          <label>
            Latitude
            <input required name="latitude" type="number" step="any" placeholder="59.3428" />
          </label>
          <label>
            Longitude
            <input required name="longitude" type="number" step="any" placeholder="18.0498" />
          </label>
          <button type="submit" className="outlineButton">
            <Icon name="pin" />
            Locate
          </button>
        </form>
        <small role="status">
          {problem
            ? "Outside the map. Enter coordinates near " + district.name + "."
            : "WGS84 decimal degrees. Test points stay in this tab."}
        </small>
      </details>
      <details className="reviewMethod">
        <summary>How areas are assigned</summary>
        <p>
          These are informal buyer areas drawn by EVI for review. The street sketch uses local
          street alignments and approximate landmarks. No official boundary file was available.
          Review the edges against a street map before adopting them.
        </p>
        <p>
          EVI checks apartments in the matching municipality against the polygons before looking at
          area labels. It uses recorded sale coordinates and approximate building matches for
          listings. Points within {margin} m of a line count in the district only. This distance is
          a review threshold.
        </p>
        <p>
          Where a point is missing, unambiguous neighbourhood labels can supply an assignment. Broad
          or ambiguous labels stay at district level. If a location falls outside the mapped
          outlines, a recognised district label or the surrounding municipality can still identify
          its parent.
        </p>
        {sales && (
          <p>
            Sales · {sales.labels} assigned by label, {sales.missing} without a precise location and{" "}
            {sales.outside} outside the outline. Source coverage varies by date, size, price and
            rooms.
          </p>
        )}
        {listings && (
          <p>
            Listings · {listings.labels} assigned by label, {listings.missing} without a precise
            location and {listings.outside} outside the outline.
          </p>
        )}
        <a className="link" href={geoFile} download={revision + ".geojson"}>
          Download proposed boundaries · GeoJSON ↓
        </a>
      </details>
    </article>
  );
}
