import { renderToStaticMarkup } from "react-dom/server";
import type { OverallBidding } from "@/lib/overall-statistics-types";

const trendChart = jest.fn((_props: { domain?: [number, number] }) => null);
jest.mock("@/components/stats/charts/trend-line-chart", () => ({
  TrendLineChart: (props: { domain?: [number, number] }) => trendChart(props),
}));
jest.mock("@/components/stats/charts/histogram-bar-chart", () => ({
  HistogramBarChart: () => null,
}));

import { BiddingSection } from "../sections/bidding-section";

const bidding: OverallBidding = {
  sample_size: 40,
  premium_pct_histogram: {
    min: -5,
    max: 5,
    bin_width: 5,
    counts: [18, 22],
    p1: -5,
    p25: -2,
    p50: 1,
    p75: 3,
    p99: 5,
    sample_size: 40,
  },
  monthly_over_under: [
    {
      month: "2026-01",
      share_over_ask: 0.55,
      share_under_ask: 0.45,
      share_at_ask: 0,
      sample_size: 40,
      is_partial: false,
    },
  ],
  top_premium_areas: [],
  bottom_premium_areas: [],
};

it("draws the share of sales over asking on a 0 to 100% axis", () => {
  renderToStaticMarkup(<BiddingSection bidding={bidding} updatedMeta="" />);
  expect(trendChart.mock.calls[0][0].domain).toEqual([0, 100]);
});
