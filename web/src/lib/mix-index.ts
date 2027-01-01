export type IndexScope = "inner" | "mapped" | "all";
type Link = { month: string; count: number; median: number; factor: number };
export type IndexSeries = { through: string; scope: IndexScope; rows: Link[] };

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function positive(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

// Send only the requested region and months to the client. Include one preceding
// observation so a 12-month change spans twelve links, not eleven.
export function readSeries(
  snapshot: unknown,
  scope: IndexScope,
  months: number,
  end: string,
): IndexSeries | undefined {
  if (!object(snapshot) || snapshot.version !== 1 || !object(snapshot.scopes)) return;
  const { through } = snapshot;
  if (
    typeof through !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(through) ||
    through > end ||
    through.slice(0, 7) !== end.slice(0, 7) ||
    ![6, 12, 24].includes(months)
  )
    return;
  const date = new Date(through);
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== through) return;
  const links: unknown = snapshot.scopes[scope];
  if (!Array.isArray(links) || links.length <= months) return;
  const rows: Link[] = [];
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - months);
  for (const link of links.slice(-months - 1) as unknown[]) {
    if (!object(link)) return;
    const { month, count, median, factor } = link;
    if (
      month !== date.toISOString().slice(0, 7) ||
      !positive(count) ||
      count < 30 ||
      !Number.isSafeInteger(count) ||
      !positive(median) ||
      median < 12000 ||
      median > 325000 ||
      !positive(factor) ||
      factor > 2 ||
      factor < 0.5
    )
      return;
    rows.push({ month, count, median, factor });
    date.setUTCMonth(date.getUTCMonth() + 1);
  }
  return { through, scope, rows };
}

export function priceChanges({ rows }: IndexSeries, monthly: boolean) {
  let index = 1;
  return rows
    .map((row, i) => {
      if (i) index *= row.factor;
      const adjusted = monthly ? row.factor : index;
      const baseline = rows[monthly ? Math.max(i - 1, 0) : 0].median;
      return { ...row, adjusted: (adjusted - 1) * 100, raw: (row.median / baseline - 1) * 100 };
    })
    .slice(monthly ? 1 : 0);
}
