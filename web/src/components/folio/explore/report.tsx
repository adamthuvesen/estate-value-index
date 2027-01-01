import { useState } from "react";
import Link from "next/link";
import { formatNumber } from "@/lib/format";
import { lookup } from "@/lib/geography";
import { areaPath, marketUrl, type District, type MarketData, type Filters } from "@/lib/market";
import type { IndexSeries } from "@/lib/mix-index";
import { MixIndex } from "../mix-index";
import { kr } from "../model";
import { Spark, Trend } from "../trend";
import { Icon } from "../ui";
import { amount, districtOnly, displayName, pct, type PopulatedMarket } from "./presentation";
import { Transactions } from "./sales";

export function Report({
  data,
  detail,
  mix,
}: {
  mix?: IndexSeries;
  data: PopulatedMarket;
  detail: boolean;
}) {
  const { filters: f, overall: s } = data;
  const place = detail ? lookup(f.area) : null;
  const parent = data.districts.find((d) => d.key === place?.district.name);
  const districts = detail
    ? (place?.zone ? data.districts.flatMap((d) => d.children ?? []) : data.districts)
        .filter((d) => d.key !== f.area && d.count >= 3)
        .sort((a, b) => Math.abs(a.unit - s.unit) - Math.abs(b.unit - s.unit))
    : data.districts;
  const link = marketUrl("/value-finder", f, { area: f.area });
  return (
    <>
      <div className="marketSpread">
        <div className="marketLead">
          <div className="eyebrow">Median sale price</div>
          <div className="bigNumber">
            {amount(s.price)} <em>kr</em>
          </div>
          <p>{kr(s.unit)} per m²</p>
          <div className="marketReading">
            <h2>
              {f.profile === "budget"
                ? "Within your range"
                : formatNumber(s.budget) + " sales at 6–9 M kr"}
            </h2>
            <p>
              {f.profile === "budget"
                ? "This selection includes only sales inside your budget. Switch to Buyer profile to see the whole price range."
                : Math.round((s.budget / s.count) * 100) +
                  "% of matching homes sold in this range."}{" "}
              {s.fee !== null && "The median reported fee was " + kr(s.fee) + " per month."}
            </p>
            {place?.zone && parent && (
              <p className="parentReading">
                {pct((s.unit / parent.unit - 1) * 100)} per m² vs{" "}
                <Link className="link" href={marketUrl(areaPath(parent.key), f)}>
                  {parent.name}
                </Link>{" "}
                · {kr(parent.unit)}/m² across {formatNumber(parent.count)} sales.
              </p>
            )}
            {s.count < 10 && <p>Small sample. A single sale can move the median substantially.</p>}
            <Link className="link" href={link}>
              Browse sales <Icon name="arrow" />
            </Link>
          </div>
        </div>
        <Trend key={JSON.stringify(f)} summary={s} />
      </div>
      {mix && <MixIndex key={mix.scope + mix.through + f.months} series={mix} />}
      <div className="twoColumns">
        <Breakdown data={data} />
        <AskingPrices summary={s} above={data.above} equal={data.equal} />
      </div>
      {place && !place.zone && parent && (
        <section className="otherAreas">
          <div className="sectionHead">
            <h2>Neighbourhoods</h2>
            <Link className="link" href={marketUrl("/areas/" + place.district.id, f)}>
              Map <Icon name="map" size={16} />
            </Link>
          </div>
          <small>
            {formatNumber(districtOnly(parent))} sales count only towards the district total.
            Neighbourhoods show matching sales.
          </small>
          <AreaLinks areas={parent.children ?? []} filters={f} neighbourhoods />
        </section>
      )}
      {districts.length > 0 && (
        <section className="otherAreas">
          <div className="sectionHead">
            <h2>{detail ? "Similar prices per m²" : "Most active areas"}</h2>
            <Link href={marketUrl("/areas", f)} className="link">
              All areas <Icon name="arrow" />
            </Link>
          </div>
          <AreaLinks areas={districts.slice(0, 4)} filters={f} />
        </section>
      )}
      <div className="sectionHead recentHeading">
        <h2>Latest sales</h2>
        <Link className="link" href={link}>
          All sales <Icon name="arrow" />
        </Link>
      </div>
      <Transactions data={data} />
    </>
  );
}

function AreaLinks({
  areas,
  filters: f,
  neighbourhoods = false,
}: {
  areas: District[];
  filters: Filters;
  neighbourhoods?: boolean;
}) {
  return areas.map((d) => (
    <Link
      className="nearDistrict"
      key={d.key}
      href={marketUrl(areaPath(d.key), f)}
      prefetch={neighbourhoods ? false : undefined}
    >
      <span>{neighbourhoods ? displayName(d) : d.name}</span>
      <small>{formatNumber(d.count)} sales</small>
      <span>
        <Spark data={d.trend} />
      </span>
      <span>{kr(d.unit)}/m²</span>
      <Icon name="right" size={16} />
    </Link>
  ));
}

const breakdowns = [
  ["distribution", "Sale price"],
  ["roomMix", "Rooms"],
  ["byFloor", "Floor"],
] as const;

function Breakdown({ data }: { data: MarketData }) {
  const [breakdown, setBreakdown] = useState<(typeof breakdowns)[number][0]>("distribution");
  const groups = data[breakdown];
  const biggest = Math.max(1, ...groups.map((g) => g.count));
  return (
    <section>
      <h2>What sold</h2>
      <div className="toggle">
        {breakdowns.map(([key, label]) => (
          <button key={key} aria-pressed={breakdown === key} onClick={() => setBreakdown(key)}>
            {label}
          </button>
        ))}
      </div>
      <div className="groupRow rowHead">
        <span>Group</span>
        <span>Sales</span>
        <span>Median / m²</span>
      </div>
      {groups.map((g) => (
        <div className="groupRow" key={g.label}>
          <span>{g.label}</span>
          <span>
            <i className="inkBar">
              <i style={{ width: (100 * g.count) / biggest + "%" }} />
            </i>
            {formatNumber(g.count)}
          </span>
          <span>{g.unit ? kr(g.unit) : "—"}</span>
        </div>
      ))}
      <small>
        {breakdown === "distribution"
          ? "Price groups are in millions of kronor."
          : "Sales with missing details are excluded from this breakdown."}
      </small>
    </section>
  );
}

function AskingPrices({
  summary: s,
  above,
  equal,
}: {
  summary: District;
  above: number;
  equal: number;
}) {
  // The graph and legend must use the same order, population and colour.
  const groups = [
    { kind: "below", label: "Below ask", count: s.asks - above - equal },
    { kind: "equal", label: "At ask", count: equal },
    { kind: "above", label: "Above ask", count: above },
  ];
  return (
    <section>
      <h2>Asking and selling</h2>
      {s.asks > 0 ? (
        <>
          <p className="explainAsk">
            For the {formatNumber(s.asks)} sales with a known ask, the median difference was{" "}
            <b>{pct(s.premium)}</b>.
          </p>
          <div className="segments" aria-hidden="true">
            {groups.map(({ kind, count }) => (
              <div key={kind} data-ask={kind} style={{ width: (100 * count) / s.asks + "%" }} />
            ))}
          </div>
          {groups.map(({ kind, label, count }) => (
            <div className="askRow" key={kind}>
              <i data-ask={kind} />
              <span>{label}</span>
              <b>{formatNumber(count)}</b>
              <span>{((100 * count) / s.asks).toFixed(1)}%</span>
            </div>
          ))}
          <small>{formatNumber(s.count - s.asks)} sales without an asking price excluded.</small>
        </>
      ) : (
        <p>None of these sales include an asking price.</p>
      )}
    </section>
  );
}
