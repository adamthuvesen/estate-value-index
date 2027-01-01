import { renderToStaticMarkup } from "react-dom/server";
import { examples } from "../examples";
import { firstBid, preferredBasis, type Report } from "../model";
import { Valuation, Method } from "../valuation";

jest.mock("../session", () => ({
  useWorkspace: () => ({
    plan: { ceiling: 9000000 },
    edition: { version: "Local H2", notes: "Legacy metadata" },
  }),
}));
const original = examples[0];
const estimate = {
  min: 6_600_000,
  max: 8_200_000,
  center: 7_300_000,
  fallback: false,
  insights: {
    recipe: "neighbourhood-v1",
    confidence: "low",
    as_of: "2026-12-01",
    lower: 6_620_010,
    upper: 8_125_000,
    limited_location: false,
    limited_budget: false,
    low_ask: true,
    challenger_price: 7_820_000,
  },
} as const;
const report: Report = {
  ...original,
  demo: undefined,
  input: { ...original.input, listing_price: "6000000" },
  estimates: {
    with_list_price: estimate,
    no_list_price: {
      ...estimate,
      insights: { ...estimate.insights, low_ask: false, challenger_price: null },
    },
  },
};
const page = (r: Report) =>
  renderToStaticMarkup(
    <Valuation
      report={r}
      basis={preferredBasis(r)}
      change={jest.fn()}
      edit={jest.fn()}
      explain={jest.fn()}
    />,
  );
test("uses a positive ask for the new model and confines specialist results to secondary details", () => {
  expect(preferredBasis(report)).toBe("with_list_price");
  expect(firstBid(report)).toBe(6_000_000);
  const html = page(report);
  expect(html).toMatch(/7.300.000/);
  expect(html).toContain("6.6–8.2 M kr");
  expect(html).toContain("Low confidence");
  expect(html).toContain("10% below");
  expect(html).not.toContain("7.8 M kr");
  const details = renderToStaticMarkup(<Method report={report} basis="with_list_price" />);
  expect(details).toContain("7.8 M kr");
  expect(details).toContain("80%");
  expect(details).not.toMatch(/Legacy metadata|35th/);
  expect(renderToStaticMarkup(<Method report={report} basis="no_list_price" />)).not.toContain(
    "Experimental comparison",
  );
});
test("retains the independent path with no ask and no confidence label for missing coordinates", () => {
  const home: Report = {
    ...report,
    input: { ...report.input, listing_price: "", latitude: "", longitude: "" },
    estimates: {
      no_list_price: {
        ...estimate,
        insights: {
          ...estimate.insights,
          low_ask: false,
          limited_location: true,
          challenger_price: null,
        },
      },
    },
  };
  const html = page(home);
  expect(preferredBasis(home)).toBe("no_list_price");
  expect(html).toContain("Confidence unavailable");
  expect(html).toContain("Band within budget");
  expect(html).toContain("No asking price supplied");
  expect(html).not.toMatch(/Low confidence|10% below|With asking price/);
});
test("fixtures retain the original independent band and explanation", () => {
  expect(preferredBasis(original)).toBe("no_list_price");
  expect(page(original)).not.toMatch(/confidence|Adaptive historical|Edit budget/);
  expect(renderToStaticMarkup(<Method report={original} basis="no_list_price" />)).toContain(
    "35th",
  );
});

test.each([
  [8_800_000, 9_000_000, "Band within budget", "meets your"],
  [8_999_999, 9_000_001, "Band crosses budget", "less than"],
  [9_000_000, 9_300_000, "Band crosses budget", "above your"],
  [9_000_001, 9_300_000, "Estimate over budget", "less than"],
])(
  "checks the selected forecast before display rounding at %i / %i",
  (point, upper, status, detail) => {
    const html = page({
      ...report,
      estimates: {
        ...report.estimates,
        with_list_price: {
          ...estimate,
          point,
          center: Math.round(point / 1e5) * 1e5,
          max: Math.ceil(upper / 1e5) * 1e5,
          insights: { ...estimate.insights, upper },
        },
      },
    });
    expect(html).toContain(status);
    expect(html).toContain(detail);
    expect(html).toContain("Edit budget");
  },
);

test("the pressure signal needs an eligible listing, and never appears for the independent route", () => {
  const input = {
    ...report.input,
    municipality: "Stockholm",
    area: "Vasastan",
    rooms: "2",
    floor: "2",
    latitude: "59.345",
    longitude: "18.047",
    living_area: "60",
  };
  const comparison = {
    primary: "reference" as const,
    candidate_price: 7130000,
    reference_price: 7300000,
    independent_reference: 7500000,
    reference_as_of: "2026-12-01",
    evidence: null,
  };
  const trial = {
    ...estimate,
    insights: { ...estimate.insights, recipe: "neighbourhood-v2" as const, comparison },
  };
  const home = { ...report, input, estimates: { ...report.estimates, with_list_price: trial } };
  expect(page(home)).toContain("High bidding pressure");
  expect(page(home)).toContain("v2 specialist");
  expect(page(home)).toContain("v1 historical band");
  for (const change of [
    { listing_price: "" },
    { floor: "0" },
    { rooms: "1" },
    { living_area: "85" },
    { listing_price: "9500000" },
  ]) {
    expect(page({ ...home, input: { ...input, ...change } })).not.toContain("bidding pressure");
  }
  expect(
    page({
      ...home,
      estimates: {
        with_list_price: { ...trial, insights: { ...trial.insights, limited_location: true } },
      },
    }),
  ).not.toContain("bidding pressure");
});
