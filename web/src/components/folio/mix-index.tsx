"use client";
import { useState } from "react";
import { formatMonthShort, formatNumber, formatSignedPct } from "@/lib/format";
import { priceChanges, type IndexSeries } from "@/lib/mix-index";
import { dateLabel, kr } from "./model";
import styles from "./mix-index.module.css";

const scopes = { inner: "Inner Stockholm", mapped: "Mapped districts", all: "Stockholm region" };

export function MixIndex({ series }: { series: IndexSeries }) {
  const [monthly, setMonthly] = useState(false);
  const [focus, inspect] = useState<string>();
  const points = priceChanges(series, monthly);
  const last = points.length - 1;
  const found = points.findIndex((point) => point.month === focus);
  const index = found < 0 ? last : found;
  const current = points[index];
  const base = formatMonthShort(series.rows[0].month);
  const month = formatMonthShort(current.month);
  const values = points.flatMap((p) => [p.raw, p.adjusted]);
  const top = Math.max(0, ...values),
    bottom = Math.min(0, ...values);
  const step = [1, 2, 5, 10, 20, 50, 100].find((s) => (top - bottom) / s <= 4) ?? 100;
  const low = Math.floor(bottom / step) * step;
  const high = Math.max(low + step, Math.ceil(top / step) * step);
  const x = (i: number) => (i * 100) / last;
  const y = (v: number) => ((high - v) / (high - low)) * 100;
  const split = points.findIndex((p) => p.month >= "2026-07");
  const description =
    month +
    " · " +
    formatSignedPct(current.adjusted) +
    " adjusted · " +
    formatSignedPct(current.raw) +
    " raw median · " +
    kr(current.median) +
    "/m² · " +
    formatNumber(current.count) +
    " sales";

  return (
    <section className={styles.section} aria-label="Mix-adjusted index">
      <div className="marketSpread">
        <div className={`marketLead ${styles.lead}`}>
          <div className="eyebrow">{scopes[series.scope]}　/　Research</div>
          <h2>Mix-adjusted index</h2>
          <p>How much did prices change after accounting for the kinds of homes that sold?</p>
          <dl className={styles.legend}>
            <div>
              <dt>Adjusted</dt>
              <dd>{formatSignedPct(current.adjusted)}</dd>
            </div>
            <div>
              <dt>Raw median</dt>
              <dd>{formatSignedPct(current.raw)}</dd>
            </div>
          </dl>
          <small>
            Change in kr/m² · {month} vs {monthly ? "previous month" : base}
          </small>
          <details className={styles.method}>
            <summary>How the index works</summary>
            <p>
              Each month EVI estimates the effect of location, size, rooms, floor, building age, fee
              and reported amenities on price per m². It uses sales up to that month, giving more
              weight to recent sales and less to outliers.
            </p>
            <p>
              We compound the estimated month-to-month changes and compare them with the change in
              the median kr/m² of the same sample. Missing sales and unrecorded differences such as
              condition can still affect both lines.
            </p>
            <p>
              This separate sample includes sales above 9 M kr. It follows the region and period
              only. EVI excludes homes outside 10–350 m² or 12,000–325,000 kr/m². The final month
              ends on {dateLabel(series.through)} without extrapolation.
            </p>
          </details>
        </div>
        <div className="plotSection">
          <div className={styles.head}>
            <div>
              <div className="eyebrow">
                {month} · {formatNumber(current.count)} sales
              </div>
              <div className="plotPrice">
                {kr(current.median)}/m² <small>median</small>
              </div>
            </div>
            <div className="toggle" role="group" aria-label="Index comparison">
              <button aria-pressed={!monthly} onClick={() => setMonthly(false)}>
                Since {base}
              </button>
              <button aria-pressed={monthly} onClick={() => setMonthly(true)}>
                Monthly
              </button>
            </div>
          </div>
          <div className={styles.chart}>
            <div aria-hidden="true">
              {split >= 0 && (
                <div className={styles.shade} style={{ left: Math.max(0, x(split - 0.5)) + "%" }} />
              )}
              {Array.from({ length: 1 + (high - low) / step }, (_, i) => high - i * step).map(
                (tick) => (
                  <div
                    key={tick}
                    className={styles.grid}
                    style={{ top: y(tick) + "%" }}
                    data-zero={tick === 0}
                  >
                    <span>{formatSignedPct(tick, 0)}</span>
                  </div>
                ),
              )}
              <svg viewBox="0 0 100 100" preserveAspectRatio="none">
                {(["raw", "adjusted"] as const).map((key) => (
                  <polyline
                    key={key}
                    fill="none"
                    stroke={key === "raw" ? "var(--accent)" : "var(--good)"}
                    strokeDasharray={key === "raw" ? "5 5" : undefined}
                    strokeWidth={key === "raw" ? 1.8 : 2.5}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                    points={points.map((p, i) => x(i) + "," + y(p[key])).join(" ")}
                  />
                ))}
              </svg>
              <div className={styles.cursor} style={{ left: x(index) + "%" }}>
                <i style={{ top: y(current.raw) + "%" }} />
                <i style={{ top: y(current.adjusted) + "%" }} />
              </div>
            </div>
            <input
              type="range"
              min={0}
              max={last}
              step={1}
              value={index}
              aria-label="Inspect index month"
              aria-valuetext={description}
              onChange={(e) => inspect(points[Number(e.target.value)].month)}
              onPointerMove={(e) => {
                if (e.pointerType !== "mouse" || e.buttons) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const i = Math.round(((e.clientX - rect.left) / rect.width) * last);
                inspect(points[Math.max(0, Math.min(last, i))].month);
              }}
            />
            <div className={styles.axis} aria-hidden="true">
              {[0, Math.floor(last / 2), last].map((i) => (
                <span key={i} style={{ left: x(i) + "%" }}>
                  {formatMonthShort(points[i].month)}
                </span>
              ))}
            </div>
          </div>
          <small className={styles.note}>
            Shading marks narrower coverage from July 2026. Sales through{" "}
            {dateLabel(series.through)} include homes above 9 M kr. Profile and room filters don’t
            apply.
          </small>
        </div>
      </div>
    </section>
  );
}
