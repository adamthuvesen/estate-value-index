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
