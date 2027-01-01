import { Fragment, useEffect, useRef, useState } from "react";
import type { Sale } from "@/lib/comparables";
import { bestMatches, matchDetails } from "@/lib/comparables-ranking";
import {
  dateLabel,
  kr,
  median,
  million,
  roundBid,
  signed,
  askingPrice,
  type Report,
} from "./model";
import { Icon, IconButton } from "./ui";

interface Selection {
  sales: Sale[];
  report: Report;
  selected: Sale | undefined;
  select: (s?: Sale) => void;
  hover: number | null;
  onHover: (id: number | null) => void;
}
type MapProps = Selection & {
  dark: boolean;
  byUnit: boolean;
  toggle: () => void;
  distance: number;
  subject: () => void;
};
// Keep the anchor fixed and displace only the price tag for co-located sales.
// Resolve in sale order so a change of list sort never moves the tags.
function labelPositions(sales: Sale[], ratio: number, width: number, height: number, zoom: number) {
  const placed = new Map<number, { left: number; top: number }>();
  const gap = width < 450 ? 66 : 85;
  for (const sale of [...sales].sort((a, b) => a.id - b.id)) {
    const angle = ((sale.angle ?? 0) * Math.PI) / 180;
    const distance = (sale.metres ?? 0) * ratio;
    const x = distance * Math.cos(angle),
      y = distance * Math.sin(angle);
    // Search outwards from each sale in short rings, leaving room for the home and map controls.
    for (let i = 0; i < 321; i++) {
      const r = Math.ceil(i / 16) * 18;
      const left = x + Math.cos((i * Math.PI) / 8) * r,
        top = y + Math.sin((i * Math.PI) / 8) * r;
      if (
        zoom === 1 &&
        (Math.abs(left) > (width - gap) / 2 || top < 60 - height / 2 || top > height / 2 - 36)
      )
        continue;
      if (zoom === 1 && left > width / 2 - 57 - gap / 2 && top > height / 2 - 164) continue;
      if (Math.abs(left) < gap / 2 + 23 && Math.abs(top) < 40) continue;
      if (
        [...placed.values()].some(
          (p) => Math.abs(p.left - left) < gap && Math.abs(p.top - top) < 35,
        )
      )
        continue;
      placed.set(sale.id, { left, top });
      break;
    }
  }
  return placed;
}
function SalesMap({
  sales,
  report,
  selected,
  select,
  hover,
  onHover,
  byUnit,
  toggle,
  dark,
  distance,
  subject,
}: MapProps) {
  const target = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [box, setBox] = useState({ width: 540, height: 404 });
  useEffect(() => {
    const node = target.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) =>
      setBox({ width: entry.contentRect.width, height: entry.contentRect.height }),
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const { width, height } = box,
    example = report.demo !== undefined;
  const ratio =
    zoom *
    (example
      ? Math.min((width / 2 - 32) / 346, (height / 2 - 47) / 280, 0.56)
      : Math.min(width - 74, height - 88) / 1000);
  const clamp = (n: number, limit: number) => Math.max(-limit, Math.min(limit, n));
  const x = clamp(pan.x, width * 0.44),
    y = clamp(pan.y, height * 0.44);
  const reset = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    select();
  };
  const size = 2200 * ratio;
  const positions = example ? null : labelPositions(sales, ratio, width, height, zoom);
  return (
    <div
      ref={target}
      className={"map" + (zoom > 1 ? " zoomed" : "") + (example ? "" : " distanceMap")}
      role="region"
      tabIndex={0}
      aria-label="Sale locations relative to the home. Use arrow keys to pan."
      onPointerDown={(e) => {
        if ((e.target as Element).closest("button") || (e.pointerType === "touch" && zoom === 1))
          return;
        drag.current = { x: e.clientX - x, y: e.clientY - y };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (drag.current) setPan({ x: e.clientX - drag.current.x, y: e.clientY - drag.current.y });
      }}
      onLostPointerCapture={() => {
        drag.current = null;
      }}
      onKeyDown={(e) => {
        if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) {
          e.preventDefault();
          setPan({
            x: x + (e.key === "ArrowLeft" ? 55 : e.key === "ArrowRight" ? -55 : 0),
            y: y + (e.key === "ArrowUp" ? 55 : e.key === "ArrowDown" ? -55 : 0),
          });
        }
      }}
    >
      <div className="plane" style={{ transform: "translate(" + x + "px," + y + "px)" }}>
        {example ? (
          <div
            className="cartography"
            style={{
              width: size,
              height: size,
              backgroundImage:
                "url(/folio/map-" + report.demo + "-" + (dark ? "dark" : "light") + ".webp)",
            }}
          />
        ) : (
          <svg
            className="rose"
            width={ratio * 1000}
            height={ratio * 1000}
            viewBox="-500 -500 1000 1000"
            aria-hidden="true"
          >
            {[100, 250, 500].map((m) => (
              <circle key={m} r={m} strokeWidth={2} fill="none" stroke="currentColor" />
            ))}
            {Array.from({ length: 72 }, (_, n) => (
              <path
                key={n}
                transform={"rotate(" + n * 5 + ")"}
                d={n % 18 === 0 ? "M0 -490V-34" : n % 3 === 0 ? "M0 -490v26" : "M0 -490v10"}
                strokeWidth={n % 18 === 0 ? 1.5 : 3}
                stroke="currentColor"
              />
            ))}
          </svg>
        )}
        <div
          className="radius-circle"
          style={{ width: ratio * distance * 2, height: ratio * distance * 2 }}
        >
          <span>{distance} m</span>
        </div>
        {sales.map((s) => {
          const angle = ((s.angle ?? 0) * Math.PI) / 180;
          const d = (s.metres ?? 0) * ratio;
          const label = byUnit ? Math.round(s.pricePerSqm / 1000) + "k" : million(s.sold);
          const chosen = s.id === selected?.id;
          const radius = example ? Math.max(width < 450 ? 47 : 58, d) : d;
          const x = radius * Math.cos(angle),
            y = radius * Math.sin(angle);
          const { left, top } = positions?.get(s.id) ?? { left: x, top: y };
          const length = Math.hypot(left - x, top - y);
          return (
            <Fragment key={s.id}>
              {!example && (
                <span
                  aria-hidden="true"
                  className={"surveyPoint" + (chosen || hover === s.id ? " lit" : "")}
                  style={{ left: x, top: y }}
                />
              )}
              {!example && (chosen || hover === s.id) && (
                <span
                  aria-hidden="true"
                  className="bearing"
                  style={{ width: d, transform: "rotate(" + angle + "rad)" }}
                />
              )}
              {length > 0 && (
                <span
                  className="leader"
                  aria-hidden="true"
                  style={{
                    left: x,
                    top: y,
                    width: length,
                    transform: "rotate(" + Math.atan2(top - y, left - x) + "rad)",
                  }}
                />
              )}
              <button
                aria-pressed={chosen}
                aria-label={s.name + " · " + kr(s.sold) + " · " + s.metres + " m"}
                className={"marker" + (chosen ? " chosen" : "") + (hover === s.id ? " hover" : "")}
                style={{ left, top }}
                onFocus={() => onHover(s.id)}
                onBlur={() => onHover(null)}
                onMouseEnter={() => onHover(s.id)}
                onMouseLeave={() => onHover(null)}
                onClick={() => select(chosen ? undefined : s)}
              >
                <span>{s.id + 1}</span>
                {label}
              </button>
            </Fragment>
          );
        })}
        <IconButton
          icon="home"
          label={"Selected home · " + report.name}
          className="target"
          onClick={subject}
        />
      </div>
      <div className="mapHead">
        <button className="mapbutton" onClick={toggle}>
          <Icon name="layers" size={16} />
          {byUnit ? "kr/m² · thousands" : "Sale price · M kr"}
          <Icon name="switch" size={14} />
        </button>
        <span className="compass">
          N
          <svg width="17" height="22" viewBox="0 0 16 22">
            <path d="M8 0L1 20l7-4 7 4Z" fill="currentColor" />
          </svg>
        </span>
      </div>
      <div className="zoom">
        <IconButton icon="locate" label="Recenter map" onClick={reset} />
        <IconButton
          icon="plus"
          label="Zoom in"
          disabled={zoom >= 3}
          onClick={() => setZoom(Math.min(3, zoom * 1.35))}
        />
        <IconButton
          icon="minus"
          label="Zoom out"
          disabled={zoom <= 1}
          onClick={() => setZoom(Math.max(1, zoom / 1.35))}
        />
      </div>
      <div className="attribution">
        <span id="scale" style={{ width: ratio * 100 }}>
          100 m
        </span>
        {example
          ? "Illustrative map"
          : report.listing?.buildingMatch
            ? "Approx. building · N ↑"
            : "Relative locations · N ↑"}
        <span className="panHint">Zoom in to pan</span>
      </div>
    </div>
  );
}
export interface Filters {
  distance: number;
  exact: boolean;
  sort: "match" | "nearest" | "latest" | "price";
}
export const initialFilters: Filters = { distance: 500, exact: false, sort: "match" };
export function filterSales(r: Report, filters: Filters) {
  const { rooms } = matchDetails(r.input);
  const sales = (r.comparisons?.sales ?? []).filter(
    (s) =>
      (s.metres === null || s.metres <= filters.distance) &&
      (!filters.exact || rooms == null || s.rooms === rooms),
  );
  switch (filters.sort) {
    case "price":
      return sales.sort((a, b) => a.pricePerSqm - b.pricePerSqm);
    case "latest":
      return sales.sort((a, b) => b.date.localeCompare(a.date));
    case "nearest":
      if (r.comparisons?.kind === "distance")
        return sales.sort((a, b) => (a.metres ?? Infinity) - (b.metres ?? Infinity));
  }
  return bestMatches(sales, r.input);
}
interface SalesProps extends Selection {
  filters: Filters;
  setFilters: (f: Filters) => void;
  dark: boolean;
  subject: () => void;
  details: (sale: Sale) => void;
  test: (v: number) => void;
}
export function Sales(props: SalesProps) {
  const {
    sales,
    report: r,
    selected,
    filters,
    setFilters,
    dark,
    subject,
    details,
    hover,
    onHover,
    test,
  } = props;
  const [byUnit, setByUnit] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = list.current;
    const row = node?.querySelector<HTMLElement>(".chosen");
    if (
      node &&
      row &&
      (row.offsetTop < node.scrollTop ||
        row.offsetTop + row.offsetHeight > node.scrollTop + node.clientHeight)
    )
      node.scrollTop = row.offsetTop - (node.clientHeight - row.offsetHeight) / 2;
    if (node && !row) node.scrollTop = 0;
  }, [selected, filters]);
  const spatial = r.comparisons?.kind === "distance",
    local = median(sales);
  const sample = selected?.pricePerSqm ?? local;
  const equivalent = sample ? roundBid(sample * +r.input.living_area) : null;
  const dates = sales.map((s) => s.date).sort();
  const dateSpan = dates.length
    ? dateLabel(dates[0]) +
      (dates.at(-1) !== dates[0] ? " – " + dateLabel(dates[dates.length - 1]) : "")
    : "";
  const hasSales = !!r.comparisons?.sales.length;
  return (
    <section id="evidence" className="chapter" tabIndex={-1} aria-labelledby="nearbyHeading">
      <div className="sectionHead">
        <div>
          <h2 id="nearbyHeading">
            {spatial ? "Nearby sales" : "Area sales"} <sup>{sales.length}</sup>
          </h2>
          <p className="muted">
            {r.input.area}
            {dateSpan && " · " + dateSpan}
            {local && " · Median " + kr(local) + "/m²"}
          </p>
        </div>
        {hasSales && (
          <div className="filters">
            {spatial && (
              <label>
                Within{" "}
                <select
                  aria-label="Sale radius"
                  value={filters.distance}
                  onChange={(e) => setFilters({ ...filters, distance: +e.target.value })}
                >
                  {[50, 150, 300, 500].map((d) => (
                    <option key={d} value={d}>
                      {d} m
                    </option>
                  ))}
                </select>
              </label>
            )}
            {matchDetails(r.input).rooms != null && (
              <button
                className="filter"
                aria-pressed={filters.exact}
                onClick={() => setFilters({ ...filters, exact: !filters.exact })}
              >
                {filters.exact ? (
                  <>
                    <Icon name="check" size={14} />
                    {r.input.rooms} rooms
                  </>
                ) : (
                  <>
                    All rooms <Icon name="switch" size={13} />
                  </>
                )}
              </button>
            )}
            <label>
              <Icon name="sort" size={15} />
              <select
                aria-label="Sort comparable sales"
                value={filters.sort}
                onChange={(e) =>
                  setFilters({ ...filters, sort: e.target.value as Filters["sort"] })
                }
              >
                <option value="match">Best matches</option>
                {spatial && <option value="nearest">Nearest</option>}
                <option value="latest">Latest</option>
                <option value="price">kr/m² ↑</option>
              </select>
            </label>
          </div>
        )}
      </div>
      {!hasSales ? (
        <p className="muted">
          {r.comparisons
            ? "No similar sales were found. Try checking the area, property type and coordinates."
            : "Sales are unavailable. Check the home details or try again later."}
        </p>
      ) : (
        <div className="plates">
          <div className="mapColumn">
            {spatial ? (
              <SalesMap
                {...props}
                key={filters.distance}
                dark={dark}
                distance={filters.distance}
                byUnit={byUnit}
                toggle={() => setByUnit(!byUnit)}
                subject={subject}
              />
            ) : (
              <div className="areaSummary">
                <div className="eyebrow">Area comparison</div>
                <h3>{r.input.area}</h3>
                <p>
                  {r.input.latitude ? "No sales matched within 500 m." : "No coordinates supplied."}{" "}
                  These sales are from the same area and municipality, within 20% of this home’s
                  size.
                </p>
              </div>
            )}
            <div className="transfer" aria-live="polite">
              {equivalent ? (
                <>
                  <div>
                    <div className="basis">
                      {selected ? (
                        <button className="saleTitle" onClick={() => details(selected)}>
                          {selected.name} <Icon name="right" size={14} />
                        </button>
                      ) : (
                        <strong>Local median</strong>
                      )}
                      <small>
                        {selected
                          ? selected.size + " m² · " + dateLabel(selected.date)
                          : kr(sample ?? 0) + "/m²"}
                      </small>
                    </div>
                    <p>
                      At {r.input.living_area} m², about <b>{kr(equivalent)}</b>
                    </p>
                  </div>
                  <button className="primary" onClick={() => test(equivalent)}>
                    Test this bid <Icon name="arrow" />
                  </button>
                </>
              ) : (
                <p>No matching sales. The estimate is unchanged.</p>
              )}
            </div>
          </div>
          <div className="results" role="region" ref={list} aria-label="Comparable homes">
            {sales.map((s) => (
              <button
                key={s.id}
                className={
                  "sale compact" +
                  (selected === s ? " chosen" : "") +
                  (hover === s.id ? " hover" : "")
                }
                onMouseEnter={() => onHover(s.id)}
                onMouseLeave={() => onHover(null)}
                onFocus={() => onHover(s.id)}
                onBlur={() => onHover(null)}
                onClick={() => details(s)}
              >
                <span className="rank">{String(s.id + 1).padStart(2, "0")}</span>
                <span className="street">
                  <b>{s.name}</b>
                  <small>
                    {s.size} m²{s.rooms != null && " · " + s.rooms + " rooms"}
                    {s.floor != null && " · Floor " + s.floor}
                  </small>
                  <small className="mobileDist">
                    {s.metres != null && s.metres + " m · "}
                    {dateLabel(s.date)}
                  </small>
                </span>
                <span className="dist">
                  {s.metres != null && s.metres + " m"}
                  <small>{dateLabel(s.date)}</small>
                </span>
                <span className="sold">
                  <b>{byUnit ? kr(s.pricePerSqm) + "/m²" : kr(s.sold)}</b>
                  <small>{byUnit ? kr(s.sold) : kr(s.pricePerSqm) + "/m²"}</small>
                </span>
                <Icon name="right" size={15} />
              </button>
            ))}
            {!sales.length && (
              <div className="empty">
                <b>No sales match.</b>
                <p>
                  {spatial && filters.distance < 500
                    ? "Try a wider radius or reset the filters."
                    : "Try including all room counts."}
                </p>
                <button className="outlineButton" onClick={() => setFilters(initialFilters)}>
                  Reset filters
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
export function SaleDetails({
  s,
  report: r,
  test,
  locate,
}: {
  s: Sale;
  report: Report;
  test: (v: number) => void;
  locate: () => void;
}) {
  const value = s.pricePerSqm * +r.input.living_area;
  const ask = askingPrice(r.input);
  return (
    <>
      <small>
        {s.metres != null ? s.metres + " m away" : r.input.area} · Sold {dateLabel(s.date)}
      </small>
      <h3>{kr(s.sold)}</h3>
      <p>
        {s.size} m²{s.rooms != null && " · " + s.rooms + " rooms"}
        {s.floor != null && " · Floor " + s.floor}
      </p>
      <dl>
        <dt>Sale per m²</dt>
        <dd>{kr(s.pricePerSqm)}</dd>
        {ask !== null && (
          <>
            <dt>Home ask per m²</dt>
            <dd>{kr(ask / +r.input.living_area)}</dd>
          </>
        )}
        <dt>At {r.input.living_area} m²</dt>
        <dd>{kr(value)}</dd>
        {ask !== null && (
          <>
            <dt>Versus home ask</dt>
            <dd>{signed(value - ask)}</dd>
          </>
        )}
      </dl>
      <p>
        Applying this price per m² to {r.name} adjusts only for size. It ignores condition, floor,
        fees and timing.
      </p>
      <button className="primary" onClick={() => test(roundBid(value))}>
        Test {kr(roundBid(value))}
      </button>
      <button className="outlineButton" onClick={locate}>
        <Icon name="pin" size={14} />
        {s.metres != null ? "Show on map" : "Area sales"}
      </button>
    </>
  );
}
