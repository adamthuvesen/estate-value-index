import { useRef, useState } from "react";
import Link from "next/link";
import { formatNumber } from "@/lib/format";
import { lookup, maps } from "@/lib/geography";
import { areaPath, marketUrl, type District, type Filters } from "@/lib/market";
import { kr } from "../model";
import { Spark } from "../trend";
import { Icon } from "../ui";
import {
  amount,
  districtOnly,
  displayName,
  pct,
  SortPicker,
  type ChangeFilters,
} from "./presentation";

const searchKey = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export function Directory({
  districts,
  filters: f,
  change,
}: {
  districts: District[];
  filters: Filters;
  change: ChangeFilters;
}) {
  const strip = useRef<HTMLElement>(null);
  const [flat, showFlat] = useState(false);
  const [opened, expand] = useState<Record<string, boolean>>({});
  const [query, search] = useState("");
  const [chosen, compare] = useState<string[]>([]);
  const term = searchKey(query);
  const children = districts.flatMap((d) => d.children ?? []);
  const matches = (d: District) => searchKey(d.name).includes(term);
  const sort = (a: District, b: District) =>
    f.order === "name"
      ? displayName(a).localeCompare(displayName(b), "sv")
      : f.order === "unit"
        ? a.unit - b.unit
        : f.order === "price"
          ? a.price - b.price
          : b.count - a.count;
  const rows = (flat ? children : districts)
    .filter((d) => matches(d) || d.children?.some(matches))
    .sort(sort);

  const all = new Map([...districts, ...children].map((d) => [d.key, d]));
  const selection = chosen.map((k) => all.get(k)).filter((d) => d !== undefined);
  const maxUnit = Math.max(1, ...selection.map((d) => d.unit));
  const toggle = (d: District) => {
    const active = selection.map((r) => r.key);
    if (active.includes(d.key)) {
      compare(active.filter((key) => key !== d.key));
      return;
    }
    if (active.length)
      requestAnimationFrame(() => strip.current?.scrollIntoView({ block: "start" }));
    compare([...active, d.key]);
  };
  function line(d: District, nested = false, expanded = false) {
    const checked = selection.includes(d);
    const district = maps.get(d.key);
    const parent = flat ? lookup(d.key)?.district : null;
    const map = district ?? parent;
    return (
      <div key={d.key} className="district" data-nested={nested}>
        <button
          className="compareTick"
          aria-label={"Compare " + d.name}
          aria-pressed={checked}
          disabled={!checked && selection.length >= 3}
          onClick={() => toggle(d)}
        >
          <Icon name={checked ? "check" : "plus"} size={15} />
        </button>
        {district ? (
          <button
            className="expandDistrict"
            aria-expanded={expanded}
            aria-label={(expanded ? "Collapse " : "Expand ") + d.name}
            onClick={() => expand({ ...opened, [d.key]: !expanded })}
          >
            <Icon name={expanded ? "down" : "right"} size={17} />
          </button>
        ) : (
          !flat && <span className="districtIndent" />
        )}
        <Link href={marketUrl(areaPath(d.key), f)} className="districtLine" prefetch={false}>
          <span>
            {displayName(d)}
            {parent && <small className="parentTag">{parent.name}</small>}
            <small>{formatNumber(d.count)} sales</small>
          </span>
          <span>{formatNumber(d.count)}</span>
          <span>
            <Spark data={d.trend} />
          </span>
          <span>
            {amount(d.price)}
            <small>{formatNumber(d.unit)} kr/m²</small>
          </span>
          <span>{formatNumber(d.unit)}</span>
          <span>{pct(d.premium)}</span>
          <Icon name="right" size={16} />
        </Link>
        {map ? (
          <Link
            className="districtMap"
            aria-label={"Map of " + map.name}
            title={"Map of " + map.name}
            prefetch={false}
            href={marketUrl("/areas/" + map.id, f, { area: parent ? d.key : "" })}
          >
            <Icon name="map" size={17} />
          </Link>
        ) : (
          <span className="districtMap" />
        )}
      </div>
    );
  }
  return (
    <>
      <div className="directoryTools">
        <div className="toggle" role="group" aria-label="Group areas">
          <button aria-pressed={!flat} onClick={() => showFlat(false)}>
            Districts
          </button>
          <button aria-pressed={flat} onClick={() => showFlat(true)}>
            Neighbourhoods
          </button>
        </div>
        <label className="search">
          <svg
            viewBox="0 0 24 24"
            width="20"
            height="20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            aria-hidden="true"
          >
            <circle cx="10" cy="10" r="7" />
            <path d="m15 15 6 6" />
          </svg>
          <input
            type="search"
            value={query}
            placeholder="Search areas"
            aria-label="Search areas"
            onChange={(e) => {
              search(e.target.value);
              expand({});
            }}
          />
        </label>
        <SortPicker view="areas" order={f.order} change={change} />
      </div>
      {selection.length > 0 ? (
        <section className="compareStrip" ref={strip}>
          <div className="sectionHead">
            <h2>{selection.length === 1 ? "Choose another area" : "Area comparison"}</h2>
            <button className="link" onClick={() => compare([])}>
              Clear
            </button>
          </div>
          <div
            className="compareGrid"
            style={{ gridTemplateColumns: "repeat(" + selection.length + ",minmax(0,1fr))" }}
          >
            {selection.map((d) => (
              <div key={d.key}>
                <button onClick={() => toggle(d)}>
                  {d.name} <Icon name="close" size={14} />
                </button>
                <strong>{amount(d.price)}</strong>
                <small>Median sale · {d.count} sales</small>
                <div className="inkBar">
                  <i style={{ width: (100 * d.unit) / maxUnit + "%" }} />
                </div>
                <b>{kr(d.unit)}/m²</b>
                <small>Median unit price</small>
                <b>{d.fee == null ? "—" : kr(d.fee)}</b>
                <small>Median monthly fee</small>
                <b>{pct(d.premium)}</b>
                <small>Median vs ask</small>
              </div>
            ))}
          </div>
        </section>
      ) : (
        <small>
          {flat
            ? "Only neighbourhoods with matching sales are shown."
            : "Expand a district to see its neighbourhoods."}{" "}
          Use + to compare up to three areas. Prices are medians in kronor.
        </small>
      )}
      <div className="directory" data-flat={flat}>
        <div className="districtLine rowHead">
          <span>Area</span>
          <span>Sales</span>
          <span>Trend / m²</span>
          <span>Sale price</span>
          <span>kr/m²</span>
          <span>vs ask</span>
        </div>
        {rows.map((d) => {
          const district = maps.get(d.key);
          if (flat || !district) return line(d);
          const expanded = opened[d.key] ?? (!!term && !matches(d));
          const subset = (d.children ?? []).slice().sort(sort);
          return (
            <div key={d.key} className="areaFamily" data-open={expanded}>
              {line(d, false, expanded)}
              {expanded && (
                <div className="districtChildren">
                  {subset.map((child) => line(child, true))}
                  <div className="parentOnly">
                    <small>
                      {formatNumber(districtOnly(d))} sales counted only in {d.name}
                    </small>
                    <Link
                      className="link"
                      prefetch={false}
                      href={marketUrl("/areas/" + district.id, f)}
                    >
                      View map <Icon name="arrow" size={14} />
                    </Link>
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {!rows.length && (
          <div className="quietEmpty">
            <h2>{flat ? "No matching neighbourhoods." : "No areas found."}</h2>
            <button
              className="link"
              onClick={() => {
                search("");
                expand({});
                if (!term) showFlat(false);
              }}
            >
              {term ? "Clear search" : "Show districts"}
            </button>
          </div>
        )}
      </div>
    </>
  );
}
