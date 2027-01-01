// Standalone examples. These values never participate in a submitted valuation.
import { SAMPLE_LISTINGS } from "@/lib/sample-data";
import { estimateRange } from "@/lib/estimate-range";
import { type Report, roundBid } from "./model";
const fixtures: [number, string, number, number, ...string[]][] = [
  [
    1,
    "Skeppargatan 24",
    8310000,
    8420000,
    "Karlavägen",
    "Riddargatan",
    "Storgatan",
    "Grev Turegatan",
    "Linnégatan",
    "Styrmansgatan",
    "Kaptensgatan",
    "Nybrogatan",
  ],
  [
    4,
    "Rådmansgatan 38",
    6630000,
    6730000,
    "Sveavägen",
    "Kammakargatan",
    "Tegnérgatan",
    "Luntmakargatan",
    "Drottninggatan",
    "Döbelnsgatan",
    "Holländargatan",
    "Wallingatan",
  ],
  [
    5,
    "Askrikegatan 11",
    7140000,
    7060000,
    "Brantingsgatan",
    "Rindögatan",
    "Furusundsgatan",
    "Sandhamnsgatan",
    "Värtavägen",
    "Furudalsvägen",
    "Erik Dahlbergsgatan",
    "Strindbergsgatan",
  ],
];
export const examples: Report[] = fixtures.map(([id, name, price, informed, ...streets], i) => {
  const input = SAMPLE_LISTINGS[id].data,
    area = +input.living_area;
  const sales = streets.map((street, j) => {
    const size = area + [1, -3, 5, -2, 3, -4, 2, 6][j];
    const sold = roundBid(
      (price / area) * size * [0.993, 0.951, 1.035, 1.013, 1.062, 0.968, 0.985, 1.023][(j + i) % 8],
    );
    return {
      name: street + " " + [32, 12, 8, 21, 26, 17, 5, 39][j],
      size,
      sold,
      pricePerSqm: Math.round(sold / size),
      rooms: +input.rooms + (j === 2 ? 1 : 0),
      floor: [2, 3, 1, 1, 4, 2, 3, 2][j],
      date: "2026-" + ["12-12", "12-03", "11-26", "11-19", "11-06", "10-29", "10-20", "10-08"][j],
      metres: [90, 132, 174, 205, 273, 310, 380, 445][j],
      angle: [216, 16, 115, 290, 182, 55, 330, 141][j],
      id: j,
    };
  });
  return {
    key: input.listing_id,
    name,
    input,
    demo: i,
    errors: {},
    estimates: {
      no_list_price: { ...estimateRange(price), fallback: true },
      with_list_price: { ...estimateRange(informed), fallback: true },
    },
    comparisons: { kind: "distance", sales },
  };
});
