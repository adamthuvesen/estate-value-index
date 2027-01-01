"use client";
import { useId, useState } from "react";
import type { District, Point } from "@/lib/market";
import { formatMonthShort, formatNumber } from "@/lib/format";
import { useWorkspace } from "./session";
import { kr, million } from "./model";
const ticks = ["unit", "price", "count"] as const;
type Metric = (typeof ticks)[number];
const labels = { unit: "Price / m²", price: "Sale price", count: "Sales" };
const format = (n: number | null, m: Metric) =>
  n === null
    ? "—"
    : m === "count"
      ? formatNumber(n)
      : m === "price"
        ? million(n) + " M kr"
        : kr(n) + "/m²";

function series(data: Point[], metric: Metric) {
  const values = data.map((p) => p[metric]);
  const numbers = values.filter((n): n is number => n != null);
  const top = Math.max(...numbers, 1);
  const bottom = metric === "count" || !numbers.length ? 0 : Math.min(...numbers);
  const pad = Math.max((top - bottom) * 0.12, top * 0.015);
  const low = Math.max(0, bottom - pad),
    high = top + pad;
  const dots = values.map((v, i) => ({
    x: (i * 100) / (data.length - 1),
    y: v === null ? null : (100 * (high - v)) / (high - low),
  }));
  const paths: string[] = [];
  let line = "";
  for (const { x, y } of dots) {
    if (y === null) {
      if (line) paths.push(line);
      line = "";
    } else line += (line ? " L" : "M") + x + "," + y;
  }
  if (line) paths.push(line);
  return { dots, paths, high, low, values };
}
export function Spark({ data }: { data: Point[] }) {
  const { paths, dots } = series(data, "unit");
  if (dots.filter((p) => p.y != null).length < 2) return <small>—</small>;
  return (
    <svg className="spark" aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
      {paths.map((d) => (
        <path
          key={d}
          d={d}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );
}
export function Trend({ summary }: { summary: District }) {
  const [metric, setMetric] = useState<Metric>("unit");
  const [focus, inspect] = useState<number | null>(null);
  const pattern = useId();
  const rows = summary.trend;
  const { edition } = useWorkspace();
  const change = edition.version ? rows.findIndex((r) => r.month === "2026-07") : -1;
  const { dots, paths, high, low, values } = series(rows, metric);
  const last = values.findLastIndex((v) => v !== null);
  const index = focus ?? (last < 0 ? rows.length - 1 : last);
  const month = rows[index];
  const count = Math.max(...rows.map((r) => r.count), 1);
  const axis = (n: number) =>
    metric === "price"
      ? million(n, 1) + " M"
      : metric === "unit"
        ? Math.round(n / 1000) + "k"
        : String(Math.round(n));
  const readout = format(values[index], metric);
  return (
    <section className="plotSection">
      <div className="plotHeader">
        <div>
          <div className="eyebrow">
            {formatMonthShort(month.month)} {metric !== "count" && " · Median"}
          </div>
          <div className="plotPrice">
            {readout}{" "}
            <small>{metric === "count" ? "sales" : formatNumber(month.count) + " sales"}</small>
          </div>
        </div>
        <div className="toggle">
          {ticks.map((m) => (
            <button
              key={m}
              aria-pressed={metric === m}
              onClick={() => {
                setMetric(m);
                inspect(null);
              }}
            >
              {labels[m]}
            </button>
          ))}
        </div>
      </div>
      <div className="plot">
        {[0, 0.5, 1].map((p) => (
          <div key={p} className="rule" style={{ top: p * 100 + "%" }}>
            <span>{axis(high - (high - low) * p)}</span>
          </div>
        ))}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <pattern
              id={pattern}
              patternUnits="userSpaceOnUse"
              width="1"
              height="3"
              patternTransform="rotate(19)"
            >
              <path d="M0 0V3" stroke="currentColor" opacity=".19" strokeWidth=".35" />
            </pattern>
          </defs>
          {metric !== "count" &&
            dots.map((p, i) => {
              const next = dots[i + 1];
              return p.y !== null && next?.y != null ? (
                <path
                  key={i}
                  d={"M" + p.x + " 100V" + p.y + "L" + next.x + " " + next.y + "V100Z"}
                  fill={"url(#" + pattern + ")"}
                />
              ) : null;
            })}
          {metric !== "count" &&
            paths.map((d) => (
              <path
                key={d}
                d={d}
                stroke="currentColor"
                strokeWidth={2.5}
                vectorEffect="non-scaling-stroke"
                fill="none"
              />
            ))}
        </svg>
        {dots.map((p, i) => (
          <div className="sample" key={i} style={{ left: p.x + "%" }}>
            {metric === "count" ? (
              <b style={{ height: 100 - (p.y ?? 100) + "%" }} data-active={index === i} />
            ) : p.y != null ? (
              <i style={{ top: p.y + "%" }} data-active={index === i} />
            ) : null}
            {i === index && <span />}
          </div>
        ))}
        {change > 0 && (
          <div
            className="sourceLine"
            style={{ left: ((change - 0.5) * 100) / (rows.length - 1) + "%" }}
          >
            <span>Jul ’26</span>
          </div>
        )}
        <input
          type="range"
          min={0}
          max={rows.length - 1}
          step={1}
          value={index}
          aria-label="Inspect month"
          aria-valuetext={formatMonthShort(month.month) + " · " + readout}
          onChange={(e) => inspect(Number(e.target.value))}
          onPointerMove={(e) => {
            if (e.pointerType === "mouse") {
              const rect = e.currentTarget.getBoundingClientRect();
              inspect(
                Math.max(
                  0,
                  Math.min(
                    rows.length - 1,
                    Math.round(((e.clientX - rect.left) * (rows.length - 1)) / rect.width),
                  ),
                ),
              );
            }
          }}
        />
      </div>
      {metric !== "count" && (
        <div className="volume" aria-hidden="true">
          {rows.map((r, i) => (
            <i
              key={i}
              data-active={index === i}
              style={{ height: (100 * r.count) / count + "%" }}
            />
          ))}
        </div>
      )}
      <div className="timeAxis">
        {[0, Math.floor(rows.length / 2), rows.length - 1].map((i) => (
          <span key={i}>{formatMonthShort(rows[i].month)}</span>
        ))}
      </div>
      {edition.version && (
        <p className="sourceNote">
          From July 2026 the source covers selected sales at 4–9 M kr. This affects the trend.
        </p>
      )}
      <small>
        {metric === "count"
          ? "Recorded sales by month."
          : "Bars show sales volume. Monthly medians require at least three sales."}{" "}
        The last month may be partial.
      </small>
    </section>
  );
}
