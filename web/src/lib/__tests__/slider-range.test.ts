import { alignRange, narrowedBounds, sameRange } from "../slider-range";

// A range input only stops at min + n * step, so an unaligned max is out of reach.
const reachableMax = ({ min, max }: { min: number; max: number }, step: number) =>
  min + Math.floor((max - min) / step) * step;

describe("alignRange", () => {
  it.each([
    [{ min: 8.3, max: 91.7 }, 1, { min: 8, max: 92 }],
    [{ min: 4_819_685, max: 20_793_222 }, 100_000, { min: 4_800_000, max: 20_800_000 }],
    [{ min: 1, max: 5 }, 1, { min: 1, max: 5 }],
  ])("lets the slider reach every home in %o", (data, step, expected) => {
    const slider = alignRange(data, step);
    expect(slider).toEqual(expected);
    expect(reachableMax(slider, step)).toBeGreaterThanOrEqual(data.max);
  });
});

describe("narrowedBounds", () => {
  const range = { min: 1, max: 5 };

  it("drops a bound that sits at the end of the slider", () => {
    expect(narrowedBounds(range, [1, 5])).toEqual([undefined, undefined]);
    expect(narrowedBounds(range, [2, 5])).toEqual([2, undefined]);
    expect(narrowedBounds(range, [1, 4])).toEqual([undefined, 4]);
  });
});

describe("sameRange", () => {
  it("tells a moved slider from one that was only focused", () => {
    expect(sameRange([1, 5], [1, 5])).toBe(true);
    expect(sameRange([1, 5], [1, 4])).toBe(false);
  });
});
