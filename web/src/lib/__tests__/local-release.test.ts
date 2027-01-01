import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";
import { GET as health } from "@/app/api/health/route";
import { POST as prefill } from "@/app/api/fetch-listing/route";
import { localHealth, localRelease } from "../local-release";
import { marketSource } from "../market-source";

const dir = mkdtempSync(join(tmpdir(), "evi-test-"));
const origin = "http://127.0.0.1:4101";
const env = process.env;
const stamp = { package_version: "1.0.0", commit_sha: "a".repeat(40) };
const row = {
  listing_id: "123",
  area: "test",
  address: "private",
  secret: "unrelated",
  url: "private",
  listing_url: "https://www.booli.se/annons/123",
  days_on_market: 90,
};
const archive = [
  { ...row, sold_date: "2024-01-01", living_area: 42 },
  { ...row, sold_date: "2025-01-01T10:00:00Z", living_area: 55 },
];
function pin(file: string, data: unknown) {
  const contents = JSON.stringify(data);
  writeFileSync(file, contents);
  return createHash("sha256").update(contents).digest("hex");
}
const release = {
  ...stamp,
  version: "Synthetic release",
  notes: "Fixture only",
  valuation_recipe: "neighbourhood-v2",
  models: { no_list_price: "b".repeat(64), with_list_price: "c".repeat(64) },
  component_sha256: { component: "d".repeat(64) },
  snapshot: { through: "2025-01-01", sales: 2, sha256: pin(join(dir, "sales"), archive) },
};
function service() {
  return {
    status: "healthy",
    valuation_recipe: release.valuation_recipe,
    component_sha256: { ...release.component_sha256 },
    models: {
      no_list_price: { ...stamp, sha256: release.models.no_list_price },
      with_list_price: { ...stamp, sha256: release.models.with_list_price },
    },
  };
}
beforeEach(() => {
  process.env = {
    ...env,
    GCS_ENABLED: "false",
    FOLIO_SYNTHETIC: "false",
    FOLIO_LOCAL_ORIGIN: origin,
    PREDICTION_API_URL: "http://127.0.0.1:4102",
    FOLIO_SNAPSHOT: join(dir, "sales"),
    EVI_LOCAL_MANIFEST: join(dir, "manifest"),
    EVI_LOCAL_MANIFEST_SHA256: pin(join(dir, "manifest"), release),
  };
});
afterEach(() => {
  process.env = env;
  jest.restoreAllMocks();
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("a bad snapshot is rejected and can be retried without falling back to public sales", async () => {
  pin(join(dir, "sales"), [row]);
  await expect(marketSource()).rejects.toThrow("integrity");
  pin(join(dir, "sales"), archive);
  const rows = await marketSource();
  expect(rows[1]).toMatchObject({
    sold_date: "2025-01-01",
    address: null,
    url: null,
    days_on_market: null,
  });
  expect(rows[1]).not.toHaveProperty("secret");
  const url = "https://booli.se/annons/123";
  const result = await prefill(
    new NextRequest(origin + "/api/fetch-listing", {
      method: "POST",
      body: JSON.stringify({ url }),
    }),
  );
  expect(await result.json()).toMatchObject({
    address: null,
    days_on_market: null,
    source_url: url,
    living_area: 55,
  });
});

test("incomplete or changed pins disable local health without calling the predictor", async () => {
  const fetcher = jest.spyOn(global, "fetch").mockRejectedValue(Error("unexpected"));
  pin(join(dir, "manifest"), {});
  expect((await health()).status).toBe(503);
  process.env.EVI_LOCAL_MANIFEST_SHA256 = pin(join(dir, "manifest"), {
    ...release,
    component_sha256: {},
  });
  await expect(localRelease()).rejects.toThrow("Invalid local release");
  delete process.env.EVI_LOCAL_MANIFEST;
  expect((await health()).status).toBe(503);
  expect(fetcher).not.toHaveBeenCalled();
});

test("a restarted service must still match both models, recipe, version and exact component set", async () => {
  const fetcher = jest.spyOn(global, "fetch").mockResolvedValueOnce(Response.json(service()));
  expect(await (await health()).json()).toMatchObject({
    snapshot: release.snapshot,
    status: "healthy",
  });
  const data = service();
  for (const change of [
    { valuation_recipe: "unknown" },
    { component_sha256: {} },
    { component_sha256: { ...data.component_sha256, extra: "a".repeat(64) } },
    { component_sha256: { component: "a".repeat(64) } },
    {
      models: {
        ...data.models,
        no_list_price: { ...data.models.no_list_price, sha256: "e".repeat(64) },
      },
    },
    {
      models: {
        ...data.models,
        with_list_price: { ...data.models.with_list_price, package_version: "2" },
      },
    },
    {
      models: {
        ...data.models,
        with_list_price: { ...data.models.with_list_price, commit_sha: "f".repeat(40) },
      },
    },
  ]) {
    fetcher.mockResolvedValueOnce(Response.json({ ...data, ...change }));
    await expect(localHealth()).rejects.toThrow("version mismatch");
  }
});

test("private mode rejects foreign hosts, origins, cross-site reads and incompatible routes", () => {
  function check(headers: Record<string, string> = {}, path = "/api/health") {
    return proxy(
      new NextRequest(origin + path, { headers: { host: "127.0.0.1:4101", ...headers } }),
    );
  }
  expect(check().headers.get("Cache-Control")).toContain("no-store");
  expect(check({ host: "localhost:4101", origin: "http://localhost:4101" }).status).toBe(200);
  expect(check({ host: "localhost:8100" }).status).toBe(403);
  expect(check({ origin: "https://example.invalid" }).status).toBe(403);
  expect(check({ "sec-fetch-site": "cross-site" }).status).toBe(403);
  expect(check({}, "/reference/areas").status).toBe(404);
  expect(check({}, "/api/value-finder").status).toBe(404);
  process.env.PREDICTION_API_URL = "https://example.invalid";
  expect(check().status).toBe(403);
  process.env = env;
  expect(check({}, "/reference/areas").status).toBe(200);
});

test("predict refuses an unverified service or a result from a different recipe", async () => {
  const fetcher = jest
    .spyOn(global, "fetch")
    .mockResolvedValueOnce(Response.json({ ...service(), models: {} }))
    .mockResolvedValueOnce(Response.json(service()))
    .mockResolvedValueOnce(
      Response.json({
        model_id: "no_list_price",
        valuation_insights: { recipe: "neighbourhood-v1" },
      }),
    );
  const request = () =>
    new NextRequest(origin + "/api/predict", {
      method: "POST",
      body: JSON.stringify({ living_area: 55 }),
    });
  await jest.isolateModulesAsync(async () => {
    const { POST } = await import("@/app/api/predict/route");
    expect((await POST(request())).status).toBe(503);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect((await POST(request())).status).toBe(503);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });
});
