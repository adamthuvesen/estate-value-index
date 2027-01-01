import { useRef, useState } from "react";
import Link from "next/link";
import { formatNumber } from "@/lib/format";
import {
  areaName,
  areaPath,
  marketUrl,
  pageSize,
  type MarketData,
  type Transaction,
} from "@/lib/market";
import { dateLabel, kr, roundBid, signed } from "../model";
import { useWorkspace } from "../session";
import { Icon, IconButton, Modal } from "../ui";
import { amount, pct, SortPicker, type ChangeFilters, type PopulatedMarket } from "./presentation";

export function SaleList({ data, change }: { data: PopulatedMarket; change: ChangeFilters }) {
  const section = useRef<HTMLElement>(null);
  const { filters: f, overall: s } = data;
  const offset = (f.page - 1) * pageSize;
  const page = (n: number) => {
    change({ page: n });
    section.current?.scrollIntoView({ block: "start" });
  };
  return (
    <section id="saleList" ref={section}>
      <div className="salesLead">
        <div>
          <small>Median sale</small>
          <strong>
            {amount(s.price)} <em>kr</em>
          </strong>
        </div>
        <div>
          <small>Median per m²</small>
          <strong>
            {formatNumber(s.unit)} <em>kr</em>
          </strong>
        </div>
        <div>
          <small>Median vs ask</small>
          <strong>{pct(s.premium)}</strong>
        </div>
        <SortPicker view="sales" order={f.order} change={change} />
      </div>
      <Transactions data={data} />
      <div className="pagination">
        <small>
          {formatNumber(offset + 1)}–{formatNumber(offset + data.sales.length)} of{" "}
          {formatNumber(s.count)}
        </small>
        <div className="actions">
          <IconButton
            label="Previous sales"
            icon="back"
            disabled={f.page === 1}
            onClick={() => page(f.page - 1)}
          />
          {f.page} / {data.pages}
          <IconButton
            label="Next sales"
            icon="arrow"
            disabled={f.page === data.pages}
            onClick={() => page(f.page + 1)}
          />
        </div>
      </div>
    </section>
  );
}

export function Transactions({ data }: { data: MarketData }) {
  const [item, select] = useState<Transaction>();
  const { report, test } = useWorkspace();
  const size = Number(report.input.living_area);
  const proposed = item ? roundBid(item.unit * size) : 0;

  return (
    <>
      <div className="saleLedger">
        <div className="transaction rowHead">
          <span>Area</span>
          <span>Sold</span>
          <span>Home</span>
          <span>Price / m²</span>
          <span>Sale price</span>
          <span>vs ask</span>
        </div>
        {data.sales.map((r, i) => (
          <button className="transaction" key={i} onClick={() => select(r)}>
            <span>
              {areaName(r.area)}
              <small>{dateLabel(r.date)}</small>
            </span>
            <span>{dateLabel(r.date)}</span>
            <span>
              {r.size} m² {r.rooms != null && " · " + r.rooms + " rm"}
              <small>{r.floor == null ? "Floor unknown" : "Floor " + r.floor}</small>
            </span>
            <span>{kr(r.unit)}</span>
            <span>
              {kr(r.price)}
              <small>{kr(r.unit)}/m²</small>
            </span>
            <span>{pct(r.premium)}</span>
            <Icon name="right" size={16} />
          </button>
        ))}
      </div>
      {item && (
        <Modal title={areaName(item.area)} close={() => select(undefined)}>
          <p>
            {dateLabel(item.date)} · {item.size} m²{" "}
            {item.rooms != null && " · " + item.rooms + " rooms"}{" "}
            {item.floor != null && " · Floor " + item.floor}
          </p>
          <h3>{kr(item.price)}</h3>
          <dl>
            <dt>Sale per m²</dt>
            <dd>{kr(item.unit)}</dd>
            <dt>Asking price</dt>
            <dd>{item.ask ? kr(item.ask) : "Unknown"}</dd>
            {item.ask && (
              <>
                <dt>Sold vs ask</dt>
                <dd>{signed(item.price - item.ask)}</dd>
              </>
            )}
            <dt>Monthly fee</dt>
            <dd>{item.fee == null ? "Unknown" : kr(item.fee)}</dd>
            <dt>Built</dt>
            <dd>{item.built ?? "Unknown"}</dd>
          </dl>
          <p>
            At {size} m², this sale works out to about <b>{kr(proposed)}</b> for {report.name}. This
            adjusts for size alone. Your estimate stays unchanged.
          </p>
          {proposed > 0 && (
            <button
              className="primary"
              onClick={() => {
                select(undefined);
                test(proposed, areaName(item.area) + " · " + dateLabel(item.date));
              }}
            >
              Test this bid <Icon name="arrow" />
            </button>
          )}
          <Link
            className="link"
            onClick={() => select(undefined)}
            href={marketUrl(areaPath(item.area), data.filters)}
          >
            View area report <Icon name="arrow" />
          </Link>
        </Modal>
      )}
    </>
  );
}
