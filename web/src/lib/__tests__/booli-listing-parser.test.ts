import boolCases from "../../../../tests/fixtures/bool_coercion_cases.json";
import { coerceBool, listingIdentity } from "@/lib/booli-listing-parser";

describe("coerceBool", () => {
  it.each(boolCases as Array<{ input: unknown; expected: boolean | null }>)(
    "fixture input %p -> %p",
    ({ input, expected }) => {
      expect(coerceBool(input)).toBe(expected);
    },
  );
});

describe("listingIdentity", () => {
  it("parses annons path", () => {
    const url = new URL("https://www.booli.se/annons/123");
    expect(listingIdentity(url)).toEqual({ kind: "annons", id: "123" });
  });
});
