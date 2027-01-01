"use client";

import { useSyncExternalStore } from "react";
import { feeScenario, readAmount, type Basis } from "@/lib/brf";
import { kr, type Report } from "./model";
import { Icon } from "./ui";
import styles from "./brf.module.css";

const checks = [
  ["Building works", "Check pipe replacement, roof repairs, land lease and approved fee changes."],
  ["Condition", "Ask for wet-room certificates, kitchen dates and quotes for repairs."],
  ["Light & noise", "Check window direction, overlooking and traffic with the windows open."],
  [
    "Floor plan",
    "Measure bedrooms, storage and load-bearing walls. Check alterations with the board.",
  ],
] as const;
type Review = {
  basis: Basis;
  sensitivity: string;
  debt: string;
  fee?: string;
  rise: number;
  reserve: string;
  ratings: string[];
  notes: string;
};
const blank: Review = {
  basis: "sensitivity",
  sensitivity: "",
  debt: "",
  rise: 1,
  reserve: "",
  ratings: [],
  notes: "",
};

// Match the shortlist's lifetime without writing private viewing notes to disk.
const reviews = new Map<string, Review>();
const observers = new Set<() => void>();
function subscribe(notify: () => void) {
  observers.add(notify);
  return () => {
    observers.delete(notify);
  };
}
function useReview(key: string) {
  return useSyncExternalStore(
    subscribe,
    () => reviews.get(key) ?? blank,
    () => blank,
  );
}
function revise(key: string, values: Partial<Review>) {
  reviews.set(key, { ...(reviews.get(key) ?? blank), ...values });
  for (const notify of observers) notify();
}

export function reserveFor(key: string) {
  return readAmount(reviews.get(key)?.reserve ?? "");
}
export function useReserve(report: Report) {
  return readAmount(useReview(report.key).reserve);
}

function Amount({
  label,
  value,
  update,
  decimals = false,
}: {
  label: string;
  value: string;
  update: (v: string) => void;
  decimals?: boolean;
}) {
  const invalid = !!value.trim() && readAmount(value, decimals) === null;
  return (
    <label className={styles.amount}>
      <span>{label}</span>
      <input
        aria-label={label}
        autoComplete="off"
        inputMode={decimals ? "decimal" : "numeric"}
        maxLength={14}
        value={value}
        onChange={(e) => update(e.target.value)}
        placeholder="Unknown"
        aria-invalid={invalid}
      />
      {invalid && (
        <small role="alert">
          {decimals ? "Use a non-negative number, e.g. 7,5." : "Use whole kronor, e.g. 4 000."}
        </small>
      )}
    </label>
  );
}

export function Brf({ report }: { report: Report }) {
  const { key, input } = report;
  const draft = useReview(key);
  const change = (fields: Partial<Review>) => revise(key, fields);
  const { basis, rise, reserve, ratings, notes } = draft;
  const sensitivity = basis === "sensitivity";
  const fee = draft.fee ?? input.monthly_fee;
  const base = readAmount(fee, true);
  const size = +input.living_area;
  const entered = readAmount(draft[basis], sensitivity);
  const scenario = feeScenario(basis, entered, base, size, rise);
  const reviewed = ratings.filter(Boolean).length;
  const flags = ratings.filter((v) => v === "ask").length;
  const provision = readAmount(reserve);
  return (
    <section id="checks" className={styles.section} aria-label="Before you bid">
      <details key={key}>
        <summary>
          <span className={styles.title}>Before you bid</span>
          <span className={styles.progress}>
            {reviewed || scenario || provision !== null ? (
              <>
                {reviewed}/{checks.length} reviewed
                {flags > 0 && <strong> · {flags} to follow up</strong>}
                {scenario && <> · +{kr(scenario.increase)}/mo</>}
                {provision !== null && <> · {kr(provision)} reserve</>}
              </>
            ) : (
              "Check the BRF, monthly fee and renovation costs"
            )}
          </span>
          <span className={styles.mark}>
            <Icon name="plus" size={20} />
          </span>
        </summary>
        {report.listing?.buildingLead && (
          <p>
            Listing text · verify with the agent　
            {[
              report.listing.buildingLead.association,
              report.listing.buildingLead.floors && report.listing.buildingLead.floors + " floors",
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        )}
        <div className={styles.grid}>
          <div className={styles.panel}>
            <div className="eyebrow">01　/　Association finances</div>
            <h3>What if borrowing costs rise?</h3>
            <div role="group" aria-label="Annual report figure" className={styles.choose}>
              <button
                type="button"
                aria-pressed={sensitivity}
                onClick={() => change({ basis: "sensitivity" })}
              >
                Interest sensitivity
              </button>
              <button
                type="button"
                aria-pressed={!sensitivity}
                onClick={() => change({ basis: "debt" })}
              >
                Debt per m²
              </button>
            </div>
            <p>
              {sensitivity ? (
                <>
                  Use <em>räntekänslighet</em> in the BRF annual report. Enter 8 if fees would need
                  to rise 8% for a one percentage point rate increase.
                </>
              ) : (
                <>
                  Use <em>skuldsättning per kvm upplåten med bostadsrätt</em>. The calculation
                  allocates gross debt by this home’s {size} m². Exclude figures based on total
                  building area.
                </>
              )}
            </p>
            <div className={styles.fields}>
              {sensitivity ? (
                <Amount
                  label="Interest sensitivity (%)"
                  value={draft.sensitivity}
                  update={(v) => change({ sensitivity: v })}
                  decimals
                />
              ) : (
                <Amount
                  label="Debt per m² (kr)"
                  value={draft.debt}
                  update={(v) => change({ debt: v })}
                />
              )}
              <Amount
                label="Monthly BRF fee (kr)"
                value={fee}
                update={(v) => change({ fee: v })}
                decimals
              />
            </div>
            <small>
              Check the base fee excludes extras such as parking. Adjust it here for this scenario
              only.
            </small>
            <div className={styles.rate}>
              <span>Rate increase</span>
              <div
                role="group"
                aria-label="Rate increase in percentage points"
                className={styles.choose}
              >
                {[0.5, 1, 2].map((n) => (
                  <button
                    type="button"
                    key={n}
                    aria-pressed={rise === n}
                    onClick={() => change({ rise: n })}
                  >
                    +{n} pp
                  </button>
                ))}
              </div>
            </div>
            <div className={styles.outcome} role="status" aria-atomic="true">
              {scenario ? (
                <>
                  <span>Extra per month</span>
                  <strong>+{kr(scenario.increase)}</strong>
                  <small>
                    {scenario.total === null ? (
                      "Add the current fee to see the total."
                    ) : (
                      <>Scenario fee · {kr(scenario.total)}/month</>
                    )}
                  </small>
                </>
              ) : (
                <span>
                  {entered === null
                    ? "Enter the annual report figure to see the monthly effect."
                    : sensitivity && !base
                      ? "Enter a positive monthly BRF fee to use sensitivity."
                      : "Check the amounts and living area."}
                </span>
              )}
            </div>
            <small>
              Assumes all BRF loans reprice by {rise} percentage {rise === 1 ? "point" : "points"}{" "}
              and members cover the full increase. Check fixed terms and fee shares. Your mortgage
              and the EVI estimate stay unchanged.
            </small>
          </div>
          <div className={styles.panel}>
            <div className="eyebrow">02　/　Viewing notes</div>
            <h3>What still needs checking?</h3>
            {checks.map(([name, question], i) => (
              <label key={name} className={styles.check}>
                <span>
                  <b>{name}</b>
                  <small>{question}</small>
                </span>
                <select
                  aria-label={name}
                  value={ratings[i] ?? ""}
                  data-flag={ratings[i]}
                  onChange={(event) => {
                    const next = [...ratings];
                    next[i] = event.target.value;
                    change({ ratings: next });
                  }}
                >
                  <option value="">Unchecked</option>
                  <option value="ok">Checked</option>
                  <option value="ask">Follow up</option>
                </select>
              </label>
            ))}
            <div className={styles.fields}>
              <Amount
                label="Renovation reserve (kr)"
                value={reserve}
                update={(v) => change({ reserve: v })}
              />
              <small>
                One-off allowance for work after purchase. Leave blank until you have a figure.
              </small>
            </div>
            <label className={styles.notes}>
              Notes for this home
              <textarea
                rows={2}
                maxLength={1400}
                value={notes}
                placeholder="Questions for the agent, dates, quotes…"
                onChange={(e) => change({ notes: e.target.value })}
              />
            </label>
          </div>
        </div>
        <div className={styles.foot}>
          <small>Kept for this home in this tab until you reload or close it.</small>
          <button
            type="button"
            className="link"
            onClick={() => change({ ...blank, fee: undefined })}
          >
            Reset checks
          </button>
        </div>
      </details>
    </section>
  );
}
