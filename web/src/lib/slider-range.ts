export interface Range {
  min: number;
  max: number;
}

export type Pair = [low: number, high: number];

/**
 * Widen a data range to whole steps. A range input only stops at
 * `min + n * step`, so with an unaligned range its last stop falls short of the
 * maximum and hides the homes above it.
 */
export function alignRange({ min, max }: Range, step: number): Range {
  return {
    min: Math.floor(min / step) * step,
    max: Math.ceil(max / step) * step,
  };
}

/** The bounds that filter anything: an end of the slider means "no limit". */
export function narrowedBounds(
  range: Range,
  [low, high]: Pair,
): [low: number | undefined, high: number | undefined] {
  return [low > range.min ? low : undefined, high < range.max ? high : undefined];
}

export function sameRange(a: Pair, b: Pair): boolean {
  return a[0] === b[0] && a[1] === b[1];
}
