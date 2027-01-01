import { NextRequest } from "next/server";
import { GET, POST } from "../predict/route";

function makeRequest(body: unknown): NextRequest {
  return new NextRequest("http://localhost/api/predict", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
}

function mockFastApiPrediction(predictedPrice: number, modelId = "no_list_price") {
  jest.spyOn(global, "fetch").mockResolvedValue(
    new Response(
      JSON.stringify({
        predicted_price: predictedPrice,
        model_used: `price_prediction_model_${modelId}.joblib`,
        model_id: modelId,
        model_type: "price_tiered_ensemble",
        requires_listing_price: modelId === "with_list_price",
        status: "success",
        input: { living_area: 55 },
      }),
      {
        status: 200,
        headers: { "content-type": "application/json" },
      },
    ),
  );
}

beforeEach(() => {
  jest.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("/api/predict", () => {
  describe("GET /api/predict", () => {
    it("should return API documentation", async () => {
      const response = await GET();
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.message).toContain("Property Price Prediction API");
      expect(data.required_fields).toContain("living_area");
      expect(data.optional_fields).toContain("listing_price");
      expect(data.allowed_models).toContain("auto");
      expect(data.allowed_models).toContain("no_list_price");
      expect(data.allowed_models).toContain("with_list_price");
    });
  });

  describe("POST /api/predict", () => {
    it("discards manual addresses and listing identifiers before scoring", async () => {
      const spy = jest
        .spyOn(global, "fetch")
        .mockResolvedValue(Response.json({ detail: [] }, { status: 422 }));
      await POST(
        makeRequest({
          listing_id: "synthetic",
          address: "Test 1",
          living_area: 55,
          model: "no_list_price",
        }),
      );
      expect(JSON.parse(String(spy.mock.calls.at(-1)?.[1]?.body))).toEqual({
        living_area: 55,
        model: "no_list_price",
      });
    });
    it("lets FastAPI validate and names the rejected fields", async () => {
      jest.spyOn(global, "fetch").mockResolvedValue(
        new Response(
          JSON.stringify({
            detail: [
              {
                loc: ["body", "living_area"],
                msg: "Input should be greater than 0",
                type: "greater_than",
              },
              { loc: ["body", "model"], msg: "Input should be auto", type: "literal_error" },
            ],
          }),
          { status: 422, headers: { "content-type": "application/json" } },
        ),
      );

      const response = await POST(makeRequest({ living_area: -1, model: "old_listing" }));
      const data = await response.json();

      expect(response.status).toBe(422);
      expect(data.error).toBe("Check these fields: living_area, model.");
    });

    it("forwards the form without blanks or the listing id", async () => {
      mockFastApiPrediction(2_136_441);

      await POST(
        makeRequest({
          listing_id: "abc",
          living_area: " 55 ",
          floor: "",
          elevator: null,
          rooms: "2.5",
          municipality: " Solna ",
          latitude: "59.361",
          longitude: "18.013",
        }),
      );

      const sent = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
      expect(sent).toEqual({
        living_area: "55",
        rooms: "2.5",
        municipality: "Solna",
        latitude: "59.361",
        longitude: "18.013",
      });
    });

    it("rejects a body that is not a JSON object before calling FastAPI", async () => {
      const fetchSpy = jest.spyOn(global, "fetch");

      const response = await POST(makeRequest([1, 2]));

      expect(response.status).toBe(400);
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("preserves safe upstream status without exposing backend details", async () => {
      jest.spyOn(global, "fetch").mockResolvedValue(
        new Response(JSON.stringify({ detail: "internal path /app/secret/model.joblib" }), {
          status: 429,
          headers: { "content-type": "application/json" },
        }),
      );

      const response = await POST(makeRequest({ living_area: 55 }));
      const data = await response.json();

      expect(response.status).toBe(429);
      expect(data.error).toContain("rate limit");
      expect(JSON.stringify(data)).not.toContain("/app/secret");
    });

    it("maps unexpected upstream failures to a safe 502", async () => {
      jest.spyOn(global, "fetch").mockResolvedValue(
        new Response(JSON.stringify({ detail: "backend stack trace" }), {
          status: 500,
          headers: { "content-type": "application/json" },
        }),
      );

      const response = await POST(makeRequest({ living_area: 55 }));
      const data = await response.json();

      expect(response.status).toBe(502);
      expect(data.error).toContain("unexpected error");
      expect(JSON.stringify(data)).not.toContain("stack trace");
    });

    it("rounds no-list predictions to the nearest 100k display range", async () => {
      mockFastApiPrediction(2_136_441);

      const response = await POST(makeRequest({ living_area: 55 }));
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.predicted_price).toBe(2_136_441);
      expect(data.rounded_predicted_price).toBe(2_100_000);
      expect(data.price_range_min).toBe(2_000_000);
      expect(data.price_range_max).toBe(2_200_000);
      expect(data.price_range_step).toBe(100_000);
    });

    it("keeps listing-aware predictions rounded to the nearest 100k", async () => {
      mockFastApiPrediction(2_136_441, "with_list_price");

      const response = await POST(makeRequest({ living_area: 55, listing_price: 2_000_000 }));
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.rounded_predicted_price).toBe(2_100_000);
      expect(data.price_range_min).toBe(2_000_000);
      expect(data.price_range_max).toBe(2_200_000);
    });

    it("clamps the lower range bound at zero", async () => {
      mockFastApiPrediction(50_000);

      const response = await POST(makeRequest({ living_area: 12 }));
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.rounded_predicted_price).toBe(100_000);
      expect(data.price_range_min).toBe(0);
      expect(data.price_range_max).toBe(100_000);
    });
  });
});

describe("adaptive valuation bands", () => {
  const details = {
    recipe: "neighbourhood-v1",
    confidence: "high",
    as_of: "2026-12-01",
    lower: 6_620_010,
    upper: 8_125_000,
    limited_location: false,
    limited_budget: false,
    low_ask: false,
    challenger_price: null,
  };
  const home = { living_area: 55, latitude: 59.3, longitude: 18.1 };
  async function score(info: unknown, input: Record<string, number>) {
    const listed = !!input.listing_price;
    jest.spyOn(global, "fetch").mockResolvedValue(
      Response.json({
        predicted_price: 7_278_000,
        input,
        model_id: listed ? "with_list_price" : "no_list_price",
        requires_listing_price: listed,
        valuation_insights: info,
      }),
    );
    return POST(makeRequest(input));
  }
  it("uses the supplied absolute bounds and keeps the experimental price separate", async () => {
    const info = { ...details, low_ask: true, challenger_price: 7_820_000 };
    const res = await score(info, { ...home, listing_price: 6_000_000 });
    expect(await res.json()).toMatchObject({
      predicted_price: 7_278_000,
      rounded_predicted_price: 7_300_000,
      price_range_min: 6_600_000,
      price_range_max: 8_200_000,
      confidence: "high",
      valuation_insights: info,
    });
  });
  it("withholds confidence without coordinates even if the server sent a rating", async () => {
    const res = await score(details, { living_area: 55 });
    expect(await res.json()).toMatchObject({
      confidence: "unavailable",
      valuation_insights: { confidence: "unavailable", limited_location: true },
    });
  });
  it("caps high confidence on limited price coverage", async () => {
    const res = await score({ ...details, limited_budget: true }, home);
    expect(await res.json()).toMatchObject({
      confidence: "medium",
      valuation_insights: { confidence: "medium", limited_budget: true },
    });
  });
  it.each([
    { low_ask: true },
    { challenger_price: 8_000_000 },
    { lower: 8_300_000 },
    { recipe: "other" },
  ])("rejects inconsistent independent details %p", async (change) => {
    const res = await score({ ...details, ...change }, home);
    expect(res.status).toBe(502);
  });
  it("accepts a separate specialist but rejects making it the listed default", async () => {
    const comparison = {
      reference_price: 7278000,
      candidate_price: 9000000,
      independent_reference: 7400000,
      reference_as_of: "2026-12-01",
      primary: "reference",
      evidence: null,
    };
    const input = { ...home, listing_price: 6700000 };
    const info = { ...details, recipe: "neighbourhood-v2", comparison };
    expect(await (await score(info, input)).json()).toMatchObject({
      predicted_price: 7278000,
      valuation_insights: { comparison },
    });
    for (const c of [
      null,
      { ...comparison, primary: "candidate" },
      { ...comparison, reference_price: 9000000 },
      { ...comparison, candidate_price: 0 },
    ]) {
      expect((await score({ ...info, comparison: c }, input)).status).toBe(502);
    }
  });
});
