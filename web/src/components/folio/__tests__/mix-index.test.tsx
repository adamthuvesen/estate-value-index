import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { renderToStaticMarkup } from "react-dom/server";
import { priceChanges, readSeries } from "@/lib/mix-index";
import { loadMixIndex } from "@/lib/mix-index-source";
import { MixIndex } from "../mix-index";

jest.mock("node:fs/promises", () => ({ readFile: jest.fn() }));

const end = "2026-12-28";
const data = Array.from({ length: 7 }, (_, i) => ({
  month: new Date(Date.UTC(2026, 5 + i, 1)).toISOString().slice(0, 7),
  count: 100,
  median: 100000 + i * 1000,
  factor: i === 0 ? 1.5 : 1.01,
  extra: "unrequested field",
}));
const snapshot = { version: 1, through: end, scopes: { inner: data } };

test("chains six changes from the preceding month and keeps the raw median separate", () => {
  const series = readSeries(snapshot, "inner", 6, end)!;
  const period = priceChanges(series, false);
  expect(period[0]).toMatchObject({ adjusted: 0, raw: 0, month: "2026-06" });
  expect(period[6].adjusted).toBeCloseTo((1.01 ** 6 - 1) * 100);
  expect(period[6].raw).toBeCloseTo(6);
  const monthly = priceChanges(series, true);
  expect(monthly).toHaveLength(6);
  expect(monthly[0].month).toBe("2026-07");
  expect(monthly[5].adjusted).toBeCloseTo(1);
  expect(monthly[5].raw).toBeCloseTo(100 / 105);
  expect(JSON.stringify(series)).not.toContain("unrequested");
});

test("rejects absent scopes, sparse months, missing links and mismatched observation dates", () => {
  expect(readSeries(snapshot, "mapped", 6, end)).toBeUndefined();
  expect(readSeries(snapshot, "inner", 24, end)).toBeUndefined();
  expect(readSeries(snapshot, "inner", 6, "2026-12-27")).toBeUndefined();
  expect(readSeries(snapshot, "inner", 6, "2027-01-03")).toBeUndefined();
  for (const change of [{ count: 10 }, { factor: NaN }, { median: null }, { month: "2026-05" }]) {
    const inner = [{ ...data[0], ...change }, ...data.slice(1)];
    expect(readSeries({ ...snapshot, scopes: { inner } }, "inner", 6, end)).toBeUndefined();
  }
});

test("shows both measures, partial coverage and accessible month inspection", () => {
  const html = renderToStaticMarkup(<MixIndex series={readSeries(snapshot, "inner", 6, end)!} />);
  expect(html).toContain("28 Dec 2026");
  expect(html).toContain("Profile and room filters don’t apply");
  expect(html).toContain("+6.2% adjusted");
  expect(html).toContain("+6.0% raw median");
  expect(html).toContain("Inspect index month");
  expect(html).not.toContain("NaN");
});

test("reads only a verified offline index, never in the synthetic edition", async () => {
  const bytes = Buffer.from(JSON.stringify(snapshot));
  const options = jest.replaceProperty(process, "env", {
    ...process.env,
    EVI_MIX_INDEX_FILE: "fixture.json",
    EVI_MIX_INDEX_SHA256: createHash("sha256").update(bytes).digest("hex"),
    GCS_ENABLED: "false",
    FOLIO_SYNTHETIC: "true",
    FOLIO_LOCAL_ORIGIN: "http://127.0.0.1:8080",
    PREDICTION_API_URL: "http://127.0.0.1:8081",
  });
  try {
    expect(await loadMixIndex("inner", 6, end)).toBeUndefined();
    expect(readFile).not.toHaveBeenCalled();
    process.env.FOLIO_SYNTHETIC = "false";
    jest.mocked(readFile).mockResolvedValueOnce(bytes);
    expect(await loadMixIndex("inner", 6, end)).toEqual(readSeries(snapshot, "inner", 6, end));
    jest.mocked(readFile).mockResolvedValueOnce(Buffer.from("different file"));
    expect(await loadMixIndex("inner", 6, end)).toBeUndefined();
  } finally {
    options.restore();
  }
});
