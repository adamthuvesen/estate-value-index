import { NextRequest } from "next/server";
import { POST } from "../route";
import { listingKey, reportFor } from "@/components/folio/model";
import { getListings } from "@/lib/listing-source";
import { parseListing } from "@/lib/listings";

jest.mock("@/lib/listing-source", () => ({ hasLocalListings: () => true, getListings: jest.fn() }));
jest.mock("@/lib/local-mode", () => ({
  acceptsLocalRequest: () => true,
  usesLocalRelease: () => false,
}));
const home = (kind: string) =>
  parseListing(
    {
      type: "Lägenhet",
      city: "Stockholm",
      id: "42",
      kind,
      url: "https://www.booli.se/" + kind + "/42",
      address: kind + " test",
      neighborhood: "Test",
      areaMinM2: 55,
      areaMaxM2: 55,
      roomsMin: 2,
      roomsMax: 2,
    },
    "2026-01-01",
    new Map(),
  )!;
const ad = home("annons"),
  residence = home("bostad");

async function lookup(url: string) {
  const result = await POST(
    new Request("http://localhost/api/listings", { method: "POST", body: JSON.stringify({ url }) }),
  );
  expect(result.status).toBe(200);
  return (await result.json()).home;
}

test("URL lookup and saved reports preserve the listing namespace", async function preservesListingNamespace() {
  jest.mocked(getListings).mockResolvedValue([ad, residence]);
  expect(await lookup("https://booli.se/bostad/test/42/?x=1")).toEqual(residence);
  expect(await lookup(ad.url)).toEqual(ad);
  expect(await lookup("https://booli.se/?id=42")).toBeNull();
  expect(listingKey(ad)).not.toBe(listingKey(residence));
  jest.mocked(getListings).mockResolvedValue([ad]);
  expect(await lookup(residence.url)).toBeNull();
});

test("both price and comparable requests keep the selected URL", async () => {
  const send = jest
    .spyOn(global, "fetch")
    .mockImplementation(async () => new Response(null, { status: 503 }));
  try {
    const report = await reportFor(residence, new AbortController().signal);
    expect(report.key).toBe(listingKey(residence));
    expect(send.mock.calls.map(([url]) => url).sort()).toEqual([
      "/api/comparables",
      "/api/predict",
    ]);
    for (const [, init] of send.mock.calls) {
      expect(JSON.parse(String(init?.body))).toMatchObject({
        listing_url: residence.url,
        listing_id: "42",
      });
    }
  } finally {
    send.mockRestore();
  }
});

test("binds a street only to an exact identity or an unambiguous legacy tracker request", async () => {
  const env = process.env;
  const send = jest
    .spyOn(global, "fetch")
    .mockImplementation(async () => Response.json({ predicted_price: 6100000 }));
  try {
    process.env = {
      ...env,
      EVI_MATCH_LISTINGS: "true",
      PREDICTION_API_URL: "http://127.0.0.1:4102",
    };
    await jest.isolateModulesAsync(async () => {
      const { POST: predict } = await import("../../predict/route");
      const input: typeof ad.input = {
        ...ad.input,
        latitude: "59.33",
        longitude: "18.07",
        model: "no_list_price",
      };
      const select = async (listing_url?: string) => {
        await predict(
          new NextRequest("http://localhost/api/predict", {
            method: "POST",
            body: JSON.stringify({ ...input, listing_url }),
          }),
        );
        const body = JSON.parse(String(send.mock.calls.at(-1)?.[1]?.body));
        expect(body).not.toHaveProperty("listing_url");
        return body.address;
      };
      const homes = [ad, residence].map((h) => ({ ...h, input }));
      jest.mocked(getListings).mockResolvedValue(homes);
      expect(await select(residence.url)).toBe(residence.name);
      expect(await select()).toBeUndefined();
      jest.mocked(getListings).mockResolvedValue([homes[0]]);
      expect(await select(residence.url)).toBeUndefined();
      expect(await select(ad.url + "3")).toBeUndefined();
      expect(await select()).toBe(ad.name);
    });
  } finally {
    send.mockRestore();
    process.env = env;
  }
});
