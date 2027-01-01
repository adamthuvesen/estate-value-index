import { renderToStaticMarkup } from "react-dom/server";
import { analyse, filtersFor, type MarketRow, type Query, type View } from "@/lib/market";
import { Explore } from "../explore";

jest.mock("next/navigation", () => ({ usePathname: () => "/areas", useRouter: () => ({}) }));
jest.mock("../session", () => ({
  useWorkspace: () => ({
    edition: { version: "", areas: ["Vasastan"], synthetic: true, listings: true },
    report: { input: { living_area: "55" } },
  }),
}));

function sale(ask: number | null, area = "Vasastan"): MarketRow {
  return {
    area,
    municipality: "Stockholm",
    property_type: "Lägenhet",
    sold_price: 7_200_000,
    listing_price: ask,
    sold_date: "2025-12-08",
    living_area: 60,
    rooms: 2,
    floor: 1,
    monthly_fee: 3450,
    construction_year: 1950,
    elevator: null,
    balcony: null,
  };
}

function render(view: View, source: MarketRow[], query: Query = {}) {
  const data = analyse(source, view, filtersFor(query), "2026-01-01")!;
  return renderToStaticMarkup(<Explore data={data} view={view} />);
}

test("keeps neighbourhood filters for sales and uses the recognised source area for valuation", () => {
  const html = render("area", [sale(null, "Vasastan Odenplan")], {
    area: "Vasastan Odenplan",
    months: "6",
  });
  const links = Array.from(
    html.matchAll(/href="([^"]+)"/g),
    (match) => new URL(match[1].replaceAll("&amp;", "&"), "https://example.invalid"),
  );
  const params = (path: string) => links.find((link) => link.pathname === path)?.searchParams;
  expect(params("/areas/vasastan")?.get("area")).toBe("Vasastan · Odenplan");
  expect(params("/value-finder")?.get("area")).toBe("Vasastan · Odenplan");
  expect(params("/value-finder")?.get("months")).toBe("6");
  expect(params("/predictor")?.get("area")).toBe("Vasastan");
  expect(html).not.toContain("NaN");
});

test("shows asking price shares for known asks only and omits the chart when none are known", () => {
  const html = render("market", [
    sale(8_000_000),
    sale(7_200_000),
    sale(6_500_000),
    sale(6_000_000),
    sale(null),
  ]);
  const above = html.match(/<div data-ask="above" style="width:([\d.]+)%"/);
  expect(above?.[1]).toBe("50");
  expect(html).toMatch(/Above ask<\/span><b>2<\/b><span>50\.0%/);
  const missing = render("market", [sale(null), sale(0)]);
  expect(missing).not.toContain("data-ask=");
  expect(missing).not.toContain("NaN");
});

test("the directory and sale register expose their own sort options only when sales match", () => {
  const rows = [sale(6_000_000)];
  const directory = render("areas", rows);
  expect(directory).toContain('aria-label="Sort areas"');
  expect(directory).toContain('value="name"');
  expect(directory).not.toContain('value="premium"');
  const sales = render("sales", rows);
  expect(sales).toContain('aria-label="Sort sales"');
  expect(sales).toContain('value="premium"');
  expect(sales).not.toContain('value="name"');
  const empty = render("sales", rows, { rooms: "4+" });
  expect(empty).not.toContain('aria-label="Sort sales"');
  expect(empty).toContain("Show all apartments");
});
