import { useState } from "react";
import { searchDefaults, isCriteria, type Criteria } from "@/lib/listings";
import { Modal, Icon } from "./ui";

const fields = [
  ["minPrice", "Minimum ask (M kr)", 0, 0.01],
  ["maxPrice", "Maximum ask (M kr)", 0.01, 0.01],
  ["minSize", "Minimum size (m²)", 1, 0.5],
  ["maxSize", "Maximum size (m²)", 1, 0.5],
  ["rooms", "Minimum rooms", 1, 0.5],
  ["fee", "Max monthly fee (kr)", 1, 1],
] as const;
const checks = [
  ["inner", "Inner city only"],
  ["above", "Above ground floor"],
  ["unpriced", "Include homes without a verified ask"],
] as const;
export function SearchEditor({
  criteria: c,
  apply,
}: {
  criteria: Criteria;
  apply: (criteria: Criteria) => void;
}) {
  const [edit, show] = useState(false);
  const [defaults, reset] = useState(false);
  const [error, warn] = useState(false);
  const draft = defaults ? searchDefaults : c;
  const close = () => {
    show(false);
    reset(false);
    warn(false);
  };
  const summary = [
    c.inner ? "Inner city" : "Stockholm",
    c.minPrice + "–" + c.maxPrice + " M kr",
    c.minSize + "–" + c.maxSize + " m²",
    c.rooms + "+ rooms",
    c.above && "Floor 1+",
    c.fee > 0 && "≤ " + c.fee + " kr/mo",
    c.unpriced && "No ask included",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <>
      <button className="editCriteria" aria-label="Edit your search" onClick={() => show(true)}>
        {summary}
        <Icon name="edit" size={14} />
      </button>
      {edit && (
        <Modal title="Your search" close={close}>
          <form
            className="homeForm criteria"
            key={String(defaults)}
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const next = { ...c };
              for (const [key] of fields) next[key] = Number(form.get(key));
              for (const [key] of checks) next[key] = form.has(key);
              if (!isCriteria(next)) {
                warn(true);
                return;
              }
              apply(next);
              close();
            }}
          >
            <div className="fieldGrid">
              {fields.map(([key, label, min, step]) => (
                <label key={key}>
                  {label}
                  <input
                    type="number"
                    step={step}
                    name={key}
                    min={min}
                    defaultValue={key === "fee" && !draft.fee ? "" : draft[key]}
                    required={key !== "fee"}
                    placeholder={key === "fee" ? "Any fee" : undefined}
                  />
                </label>
              ))}
            </div>
            {checks.map(([key, label]) => (
              <label className="checkLine" key={key}>
                <input name={key} type="checkbox" defaultChecked={draft[key]} />
                {label}
              </label>
            ))}
            <small>
              Applies to Your search in this tab. A fee limit excludes homes with unknown fees.
              Homes without an ask bypass price limits when included.
            </small>
            {error && <p role="alert">Check that each maximum is at least its minimum.</p>}
            <div className="formActions">
              <button
                className="link"
                type="button"
                onClick={(event) => {
                  event.currentTarget.form?.reset();
                  reset(true);
                  warn(false);
                }}
              >
                Use defaults
              </button>
              <button className="primary">
                Apply search <Icon name="arrow" />
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
