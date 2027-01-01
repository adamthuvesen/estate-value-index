import { renderToStaticMarkup } from "react-dom/server";
import { feeScenario, readAmount } from "@/lib/brf";
import { Brf } from "../brf";
import { examples } from "../examples";

test("Swedish BRF figures keep missing, malformed and zero amounts distinct", () => {
  for (const raw of ["", "  ", "-1", "12 34", "5.5", "+5", "1e5", "1,000", "∞", "NaN", "4 500 kr"])
    expect(readAmount(raw)).toBeNull();
  expect(readAmount("0")).toBe(0);
  expect(readAmount("140 000")).toBe(140000);
  expect(readAmount("1\u202f120\u00a0000")).toBe(1120000);
  expect(readAmount(" 8,25 ", true)).toBe(8.25);
  expect(readAmount(" 8.25 ", true)).toBe(8.25);
  expect(readAmount("1,000", true)).toBeNull();
});
test("reported fee sensitivity is percent per percentage point", () => {
  expect(feeScenario("sensitivity", 8, 4000, 60, 1)).toEqual({ increase: 320, total: 4320 });
  expect(feeScenario("sensitivity", 8, 4000, 90, 2)).toEqual({ increase: 640, total: 4640 });
  expect(feeScenario("sensitivity", 8, 4000, 90, 0.5)).toEqual({ increase: 160, total: 4160 });
  expect(feeScenario("sensitivity", 8, null, 60, 1)).toBeNull();
  expect(feeScenario("sensitivity", 8, 0, 60, 1)).toBeNull();
  expect(feeScenario("sensitivity", null, 4000, 60, 1)).toBeNull();
});
test("the area approximation allocates annual interest once and can show an unknown total", () => {
  expect(feeScenario("debt", 10000, 4000, 60, 1)).toEqual({ increase: 500, total: 4500 });
  expect(feeScenario("debt", 10000, null, 60, 2)).toEqual({ increase: 1000, total: null });
  expect(feeScenario("debt", 0, 2500, 60, 2)).toEqual({ increase: 0, total: 2500 });
  expect(feeScenario("debt", 10000, 4000, NaN, 1)).toBeNull();
  expect(feeScenario("debt", 10000, 4000, 0, 1)).toBeNull();
  expect(feeScenario("debt", -10000, 4000, 60, 1)).toBeNull();
});
test("the initial review makes no unstated association or viewing assumptions", () => {
  const html = renderToStaticMarkup(<Brf report={examples[0]} />);
  expect(html).toContain("Before you bid");
  expect(html).toContain("Enter the annual report figure");
  expect(html).not.toContain("Scenario fee");
  expect(html).toContain("Renovation reserve");
  expect(html.match(/selected="">Unchecked/g)).toHaveLength(4);
});
