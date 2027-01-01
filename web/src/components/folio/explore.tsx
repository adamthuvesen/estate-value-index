"use client";
import { useState, useTransition, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  areaName,
  areaPath,
  marketUrl,
  type Filters,
  type MarketData,
  type View,
} from "@/lib/market";
import { lookup, maps } from "@/lib/geography";
import { formatNumber, formatMonthShort } from "@/lib/format";
import { dateLabel } from "./model";
import { useWorkspace } from "./session";
import { Icon, Modal } from "./ui";
import { Harbour } from "./harbour";
import { initialQuery } from "@/lib/listings";
import type { IndexSeries } from "@/lib/mix-index";
import { Directory } from "./explore/directory";
import { Report } from "./explore/report";
import { SaleList } from "./explore/sales";
import { hasSales, type ChangeFilters } from "./explore/presentation";

const headings = {
  areas: { title: "Areas", subtitle: "Area index", variant: 3 },
  sales: { title: "Sales", subtitle: "Sale register", variant: 1 },
  market: { title: "Stockholm", subtitle: "Market report", variant: 2 },
  area: { title: "", subtitle: "", variant: 4 },
} as const satisfies Record<View, { title: string; subtitle: string; variant: number }>;

export function Explore({ view, data, mix }: { view: View; data: MarketData; mix?: IndexSeries }) {
  const router = useRouter(),
    path = usePathname();
  const [pending, start] = useTransition();
  const { edition, remember, setQuery, query } = useWorkspace();
  const f = data.filters;
  useEffect(() => {
    remember(f);
  }, [f, remember]);
  const [about, show] = useState(false);
  const detail = view === "area";
  const change: ChangeFilters = (next) =>
    start(() =>
      router.push(marketUrl(path, f, { area: detail ? "" : f.area, order: f.order, ...next }), {
        scroll: false,
      }),
    );
  const heading = headings[view];
  const match = detail ? lookup(f.area) : null;
  // A grouped EVI district may not be a recognised source area for valuation.
  const requestedArea = match?.district.name ?? areaName(f.area);
  const valuationArea = match
    ? [match.zone?.name, requestedArea].find((name) => name && edition.areas.includes(name))
    : requestedArea;
  const homeLink =
    "/predictor?" +
    new URLSearchParams({
      area: valuationArea ?? "",
      municipality:
        data.municipality || (match ? (match.district.municipality ?? "Stockholm") : ""),
    });
  const source = edition.synthetic ? "Synthetic sales" : edition.version || "Recorded sales";
  return (
    <article className="explore history" data-view={view} aria-busy={pending}>
      <div className="folioHeading">
        <div>
          {detail ? (
            <div className="reportTrail">
              <Link className="eyebrow" href={marketUrl("/areas", f)}>
                <Icon name="back" size={14} />
                All areas
              </Link>
              {match?.zone && (
                <>
                  <Icon name="right" size={12} />
                  <Link className="eyebrow" href={marketUrl(areaPath(match.district.name), f)}>
                    {match.district.name}
                  </Link>
                </>
              )}
            </div>
          ) : (
            <div className="eyebrow">
              {f.inner ? "Inner Stockholm" : f.mapped ? "Mapped districts" : "Stockholm region"}
              <span className="editionTitle">
                　/　
                {heading.subtitle}
              </span>
            </div>
          )}
          <h1>{detail ? (match?.zone?.name ?? areaName(f.area)) : heading.title}</h1>
        </div>
        <Harbour variant={heading.variant} />
        <div className="asOf">
          {match && (
            <Link
              className="areaRoute"
              prefetch={false}
              href={marketUrl("/areas/" + match.district.id, f, { area: match.zone ? f.area : "" })}
            >
              <Icon name="map" size={15} /> {match.district.name} map
            </Link>
          )}
          <button onClick={() => show(true)}>
            {source} <Icon name="info" size={15} />
          </button>
          <small>
            {formatMonthShort(data.months[0])} – {dateLabel(data.end)}
          </small>
        </div>
      </div>
      <Controls filters={f} view={view} change={change} areaKeys={data.areaKeys} />
      <div className="contextLine">
        <small>
          {f.profile === "all" ? "All sizes and floors" : "50–75 m² · Above ground floor"}
          {f.profile === "budget" ? " · Sold for 6–9 M kr" : ""} ·{" "}
          {formatNumber(data.overall?.count ?? 0)} sales
        </small>
        {detail && edition.listings && data.municipality === "Stockholm" && (
          <Link
            href="/listings"
            className="link"
            onClick={() =>
              setQuery({
                ...initialQuery,
                criteria: query.criteria,
                scope: "all",
                area: f.area,
              })
            }
          >
            Listings here <Icon name="arrow" size={15} />
          </Link>
        )}
        {detail && (
          <Link href={homeLink} className="link">
            {valuationArea ? "Value a home here" : "Enter home details"}{" "}
            <Icon name="arrow" size={15} />
          </Link>
        )}
      </div>
      {!hasSales(data) ? (
        <div className="quietEmpty">
          <h2>No sales match these filters.</h2>
          <p>Try all sizes and floors or use a longer period.</p>
          <button
            className="link"
            onClick={() =>
              change({
                months: 24,
                profile: "all",
                rooms: "",
                inner: false,
                mapped: false,
                area: "",
              })
            }
          >
            Show all apartments <Icon name="arrow" />
          </button>
        </div>
      ) : view === "areas" ? (
        <Directory districts={data.districts} filters={f} change={change} />
      ) : view === "sales" ? (
        <SaleList data={data} change={change} />
      ) : (
        <Report data={data} detail={detail} mix={mix} />
      )}
      <div className="endnote">
        {edition.synthetic
          ? "Synthetic test sales."
          : edition.version
            ? mix
              ? "The sales report covers selected H2 sales at 4–9 M kr, 40–80 m² and 2–4 rooms. The index also includes sales above 9 M kr."
              : "The latest H2 source covers selected sales at 4–9 M kr, 40–80 m² and 2–4 rooms."
            : "Based on available apartment sales."}{" "}
        Changes in the mix of homes can move the median.{" "}
        <button className="link" onClick={() => show(true)}>
          About the data
        </button>
      </div>
      {about && (
        <Modal title="About the data" close={() => show(false)}>
          <p>
            {edition.notes ||
              (edition.synthetic
                ? "This environment contains synthetic sales for testing."
                : "These figures describe the available sold listings.")}
          </p>
          <p>
            The buyer profile includes apartments with 2 or more rooms, 50–75 m² and a recorded
            floor above zero. Select Profile · 6–9 M to limit the results to that sale price range.
            The inner city filter covers Kungsholmen, Södermalm, Vasastan, Östermalm, Norrmalm and
            Gärdet in Stockholm municipality. Mapped districts include all {maps.size} districts
            with EVI neighbourhood maps. The entire region also includes areas with their original
            labels.
          </p>
          <p>
            EVI uses approximate neighbourhood boundaries. A sale counts once in its district and
            can belong to one neighbourhood. Locations within 20 metres of a line stay at district
            level. If coordinates are missing, we use the recorded area when it gives a clear match.
            District medians include every matching sale, including those without a neighbourhood.
          </p>
          <p>
            Periods end on the latest recorded sale in this dataset. The first and last months may
            be incomplete. Price per m² is the median of individual sale prices divided by area.
            Asking price comparisons include only positive recorded asks.
          </p>
          {edition.version && (
            <p>
              The latest source is restricted by price, size and room count. Its coverage differs
              from the older archive. Read trends as a description of these sales only.
            </p>
          )}
        </Modal>
      )}
    </article>
  );
}

function Controls({
  filters: f,
  view,
  change,
  areaKeys,
}: {
  filters: Filters;
  view: View;
  change: ChangeFilters;
  areaKeys: string[];
}) {
  return (
    <div className="controls">
      <div className="controlGroup">
        <label className="pick">
          <Icon name="home" size={15} />
          <select
            aria-label="Home profile"
            value={f.profile}
            onChange={(e) => change({ profile: e.target.value as Filters["profile"], rooms: "" })}
          >
            <option value="fit">Buyer profile</option>
            <option value="budget">Profile · 6–9 M</option>
            <option value="all">All apartments</option>
          </select>
        </label>
        <label className="pick">
          <select
            aria-label="Rooms"
            value={f.rooms}
            onChange={(e) => change({ rooms: e.target.value })}
          >
            <option value="">{f.profile === "all" ? "All rooms" : "2+ rooms"}</option>
            {f.profile === "all" && <option value="1">1 room</option>}
            <option value="2">2 rooms</option>
            <option value="3">3 rooms</option>
            <option value="4+">4+ rooms</option>
          </select>
        </label>
        {view !== "area" && (
          <label className="pick">
            <select
              aria-label="Region"
              value={f.inner ? "inner" : f.mapped ? "mapped" : "all"}
              onChange={(e) =>
                change({
                  inner: e.target.value === "inner",
                  mapped: e.target.value === "mapped",
                  area: "",
                })
              }
            >
              <option value="inner">Inner city</option>
              <option value="mapped">Mapped districts</option>
              <option value="all">Entire region</option>
            </select>
          </label>
        )}
        {view === "sales" && (
          <label className="pick areaSelect">
            <Icon name="pin" size={15} />
            <select
              aria-label="Area"
              value={f.area}
              onChange={(e) => change({ area: e.target.value })}
            >
              <option value="">All areas</option>
              {areaKeys.map((k) => (
                <option value={k} key={k}>
                  {areaName(k)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="toggle">
        {[6, 12, 24].map((m) => (
          <button key={m} aria-pressed={f.months === m} onClick={() => change({ months: m })}>
            {m} mo
          </button>
        ))}
      </div>
    </div>
  );
}
