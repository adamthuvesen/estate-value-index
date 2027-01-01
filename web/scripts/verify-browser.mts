/** Real Next.js, synthetic homes and a deterministic predictor. The serve drive tests model files. */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import next from "next";
import type { PredictionResponse } from "../src/lib/generated/api-types";
import { chromium, type Browser } from "playwright";

const stamp = { package_version: "1.0.0", commit_sha: "a".repeat(40) };
const models = { no_list_price: "b".repeat(64), with_list_price: "c".repeat(64) };
const pins = {
  valuation_recipe: "neighbourhood-v2" as const,
  component_sha256: {
    independent_xgb: "d".repeat(64),
    listed_stack: "e".repeat(64),
    spatial_reference: "f".repeat(64),
  },
};
const host = "127.0.0.1",
  day = new Date().toISOString().slice(0, 10);
const location = { municipality: "Stockholm", latitude: 59.343, longitude: 18.046 };

function home(kind: string, id: string, address: string, ask: number | null, floor: number) {
  return {
    kind,
    id,
    address,
    url: "https://www.booli.se/" + kind + "/" + id,
    city: "Stockholm",
    type: "Lägenhet",
    neighborhood: "Vasastan",
    floor,
    status: "Till salu",
    roomsMin: 2,
    roomsMax: 2,
    areaMinM2: 60,
    areaMaxM2: 60,
    priceMinSek: ask,
    priceMaxSek: ask,
  };
}
const priced = home("annons", "42", "Testgatan 1", 7000000, 3);
const unpriced = home("bostad", "42", "Testgatan 2", null, 2);
const unlocated = home("annons", "43", "Testgatan 3", 7200000, 0);

function configure(dir: string) {
  function pin(file: string, text: string) {
    writeFileSync(join(dir, file), text, { flag: "wx" });
    return createHash("sha256").update(text).digest("hex");
  }
  const listings = [priced, unpriced, unlocated];
  const geo = [priced, unpriced]
    .map(({ address }) => JSON.stringify({ ...location, address, sold_date: "2025-01-01" }))
    .join("\n");
  const sales = [1, 2, 3].map((i) => ({
    ...location,
    latitude: location.latitude + i / 2000,
    area: "Vasastan",
    property_type: "Lägenhet",
    living_area: 60,
    rooms: 2,
    floor: 3,
    listing_id: String(i),
    sold_date: day,
    sold_price: 7400000 + i * 50000,
  }));
  const manifest = {
    ...pins,
    ...stamp,
    models,
    version: "Synthetic check",
    notes: "Testing only",
    snapshot: { sales: sales.length, through: day, sha256: pin("sales", JSON.stringify(sales)) },
  };
  Object.assign(process.env, {
    EVI_LOCAL_MANIFEST: join(dir, "manifest"),
    EVI_TRACKER_FILE: join(dir, "tracker", "current.json"),
    EVI_LOCAL_MANIFEST_SHA256: pin("manifest", JSON.stringify(manifest)),
    FOLIO_SNAPSHOT: join(dir, "sales"),
    FOLIO_LISTINGS_DATE: day,
    FOLIO_LISTINGS_FILE: join(dir, "homes"),
    FOLIO_LISTINGS_SHA256: pin("homes", JSON.stringify({ count: listings.length, listings })),
    FOLIO_GEO_FILE: join(dir, "geo"),
    FOLIO_GEO_SHA256: pin("geo", geo),
  });
}

function prediction(input: Record<string, unknown>): PredictionResponse {
  assert(input.model === "with_list_price" || input.model === "no_list_price");
  assert(!("listing_url" in input) && !("listing_id" in input), "catalogue identity reached model");
  const listed = input.model === "with_list_price";
  assert.equal(Object.hasOwn(input, "listing_price"), listed, "ask leaked or missing");
  const price = listed ? 7800000 : 7600000;
  return {
    model_id: input.model,
    model_type: "fixture",
    model_used: pins.valuation_recipe,
    requires_listing_price: listed,
    input: {
      living_area: Number(input.living_area),
      latitude: input.latitude ? Number(input.latitude) : null,
      longitude: input.longitude ? Number(input.longitude) : null,
      listing_price: listed ? Number(input.listing_price) : null,
    },
    predicted_price: price,
    valuation_insights: {
      recipe: pins.valuation_recipe,
      as_of: day,
      lower: 6800000,
      upper: 8300000,
      confidence: "medium",
      limited_budget: false,
      limited_location: !input.latitude,
      low_ask: false,
      challenger_price: null,
      comparison: {
        reference_price: price,
        reference_as_of: day,
        candidate_price: price,
        independent_reference: 7600000,
        primary: "reference",
        evidence: listed
          ? null
          : {
              coordinates_used: !!input.latitude,
              address_used: false,
              same_address_count: 0,
              same_street_count: 0,
              matched_count: 0,
              mean_distance_m: null,
              mean_age_days: null,
            },
      },
    },
  };
}

async function listen(server: Server) {
  await new Promise<void>((resolve, reject) =>
    server.once("error", reject).listen(0, host, resolve),
  );
  const address = server.address();
  assert(address && typeof address === "object");
  return "http://" + host + ":" + address.port;
}

async function exercise(browser: Browser, origin: string, width: number) {
  const page = await browser.newPage({
    viewport: { width, height: 900 },
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(4500);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.route("**/*", (route) => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    errors.push("external request");
    return route.abort();
  });
  const button = (name: string) => page.getByRole("button", { name, exact: true }).first().click();
  const read = (selector: string) => page.locator(selector).first().innerText();
  const bid = async () => Number((await read("#bid")).replace(/\D/g, ""));
  async function checkHome(target: typeof priced) {
    await page.locator(".display").waitFor();
    assert.equal(await read("h1"), target.address);
    assert.equal(await page.locator(".provenance a").getAttribute("href"), target.url);
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      "horizontal overflow",
    );
  }
  async function change(target: typeof priced) {
    await button("Change home");
    await page.locator("#listingUrl").fill(target.url);
    await button("Import");
    await page.locator("dialog").waitFor({ state: "detached" });
    await checkHome(target);
  }
  try {
    await page.goto(origin);
    await checkHome(priced);
    await button("Save to shortlist");
    await button("Independent");
    const independent = await read(".display");
    await button("With asking price");
    const listed = await read(".display");
    assert.notEqual(independent, listed);
    assert.equal(await bid(), priced.priceMinSek);
    await button("Nearby sales");
    await page.locator(".marker").first().click();
    const equivalent = Number((await read(".transfer b")).replace(/\D/g, ""));
    await page.locator(".transfer .primary").click();
    assert(
      equivalent > 0 && equivalent !== priced.priceMinSek,
      "Expected a distinct comparable bid",
    );
    assert.equal(await bid(), equivalent);
    assert.equal(await read(".display"), listed);
    await page.locator("#slider").press("End");
    const draft = await bid();
    await change(unpriced);
    assert.equal(await read(".display"), independent);
    assert.equal(
      await page.locator(".toggle,.marker.chosen,.sale.chosen,.referenceSale").count(),
      0,
    );
    assert.notEqual(await bid(), draft);
    await change(unlocated);
    assert.equal(await page.locator(".map,.marker").count(), 0);
    assert.equal(await bid(), unlocated.priceMinSek);
    await page.locator(".mast nav").getByText("Shortlist").first().click();
    await page.locator(".openSaved").first().click();
    await checkHome(priced);
    assert.equal(await bid(), draft);
    let predictions = 0;
    page.on("request", (req) => {
      if (req.url() === origin + "/api/predict") predictions++;
    });
    await page.locator(".mast nav").getByText("Listings").first().click();
    await page.getByRole("button", { name: /All homes/ }).click();
    await page.locator(".listingStrip").nth(2).waitFor({ state: "attached" });
    assert.equal(predictions, 0, "matching previews should not rescore the page");
    await page.locator(".listingGrid").filter({ hasText: unpriced.address }).click();
    await checkHome(unpriced);
    assert.equal(predictions, 1, "opening an unpriced home should score it once");
    await page.goto(origin + "/brief");
    await page
      .getByRole("group", { name: "Brief views" })
      .getByRole("button", { name: /Tracker/ })
      .click();
    const tracker = await page.getByRole("region", { name: "Prediction tracker" }).innerText();
    assert.match(tracker, /3 homes tracked · 3 pending · 0 excluded/);
    assert.match(tracker, /Of 3 active homes, 2 have a verified ask/);
    assert.deepEqual(errors, []);
  } catch (error) {
    console.error(width, errors);
    throw error;
  } finally {
    await page.close();
  }
}

async function verify() {
  assert.equal(process.env.GCS_ENABLED, "false");
  assert(process.env.HOME && process.env.EVI_BROWSER_FIXTURES === process.env.HOME);
  const api = createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/health")
      return res.end(
        JSON.stringify({
          ...pins,
          status: "healthy",
          models: Object.fromEntries(
            Object.entries(models).map(([id, sha256]) => [id, { ...stamp, sha256 }]),
          ),
        }),
      );
    assert.equal(req.url, "/predict");
    let body = "";
    for await (const chunk of req) body += chunk;
    res.end(JSON.stringify(prediction(JSON.parse(body))));
  });
  const web = createServer();
  try {
    configure(process.env.HOME);
    process.env.PREDICTION_API_URL = await listen(api);
    const origin = await listen(web);
    process.env.FOLIO_LOCAL_ORIGIN = origin;
    const app = next({
      dev: false,
      dir: join(process.cwd(), "web"),
      hostname: host,
      port: Number(new URL(origin).port),
    });
    try {
      await app.prepare();
      web.on("request", app.getRequestHandler());
      const response = await fetch(origin + "/api/health");
      assert(response.ok, "Local release health check failed");
      assert.deepEqual((await response.json()).component_sha256, pins.component_sha256);
      assert(process.env.EVI_VERIFY_PYTHON);
      await promisify(execFile)(process.env.EVI_VERIFY_PYTHON, [
        ".agents/skills/verify-estate-value-index/probes/tracker.py",
        new URL(origin).port,
      ]);
      const browser = await chromium.launch();
      try {
        for (const width of [390, 1440]) await exercise(browser, origin, width);
      } finally {
        await browser.close();
      }
    } finally {
      await app.close();
    }
  } finally {
    for (const server of [web, api]) {
      server.close();
      server.closeAllConnections();
    }
  }
}
try {
  await verify();
  console.log("EVI_BROWSER_OK");
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
