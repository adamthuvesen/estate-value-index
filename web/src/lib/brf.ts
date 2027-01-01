export type Basis = "sensitivity" | "debt";

// Accept Swedish decimal commas and grouped thousands. Blank means unknown,
// while an explicit zero can be supported by a debt-free annual report.
export function readAmount(text: string, decimals = false) {
  const cleaned = text.trim().replace(/[\u00a0\u202f]/g, " ");
  const pattern = decimals
    ? /^(?:\d+|\d{1,3}(?: \d{3})+)(?:[.,]\d{1,2})?$/
    : /^(?:\d+|\d{1,3}(?: \d{3})+)$/;
  if (!pattern.test(cleaned)) return null;
  const amount = Number(cleaned.replaceAll(" ", "").replace(",", "."));
  return Number.isSafeInteger(Math.floor(amount)) ? amount : null;
}

export function feeScenario(
  basis: Basis,
  reported: number | null,
  fee: number | null,
  area: number,
  rise: number,
) {
  if (
    reported === null ||
    !Number.isFinite(reported) ||
    reported < 0 ||
    !Number.isFinite(rise) ||
    rise < 0 ||
    (fee !== null && (!Number.isFinite(fee) || fee < 0))
  )
    return null;
  // Räntekänslighet is the % increase in annual member fees needed to
  // offset a one percentage point rise in the rate on all association loans.
  // Alternatively spread higher gross interest across member-owned area.
  if (basis === "sensitivity" && !fee) return null;
  if (basis === "debt" && (!Number.isFinite(area) || area <= 0)) return null;
  const increase =
    basis === "sensitivity"
      ? ((fee ?? 0) * reported * rise) / 100
      : (area * reported * rise) / 1200;
  if (!Number.isSafeInteger(Math.round(increase))) return null;
  return { increase, total: fee === null ? null : fee + increase };
}
