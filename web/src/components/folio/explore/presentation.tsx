import { lookup } from "@/lib/geography";
import type { District, Filters, MarketData } from "@/lib/market";
import { million } from "../model";
import { Icon } from "../ui";

export type ChangeFilters = (next: Partial<Filters>) => void;

export type PopulatedMarket = MarketData & { overall: District };
export function hasSales(data: MarketData): data is PopulatedMarket {
  return data.overall !== null;
}

export const pct = (n: number | null) =>
  n === null ? "—" : (n > 0 ? "+" : "") + n.toFixed(1) + "%";
export const amount = (n: number | null) => (n === null ? "—" : million(n) + " M");

export function districtOnly(d: District) {
  return d.count - (d.children ?? []).reduce((sum, r) => sum + r.count, 0);
}
export function displayName(d: District) {
  return lookup(d.key)?.zone?.name ?? d.name;
}

const sortOptions = {
  areas: { recent: "Most sales", name: "Area name", price: "Lowest median", unit: "Lowest kr/m²" },
  sales: {
    recent: "Latest first",
    price: "Lowest price",
    high: "Highest price",
    unit: "Lowest kr/m²",
    premium: "Lowest vs ask",
  },
};

export function SortPicker({
  view,
  order,
  change,
}: {
  view: keyof typeof sortOptions;
  order: Filters["order"];
  change: ChangeFilters;
}) {
  return (
    <label className="pick">
      <Icon name="sort" />
      <select
        aria-label={"Sort " + view}
        value={order}
        onChange={(e) => change({ order: e.target.value })}
      >
        {Object.entries(sortOptions[view]).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}
