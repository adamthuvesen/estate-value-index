import { useState } from "react";
import { useWorkspace } from "./session";
import { Icon, Modal } from "./ui";
import { kr, million } from "./model";
import { cashFlow, initialPlan, type Plan } from "./finance";

export function CostBar({ flow, scale }: { flow: ReturnType<typeof cashFlow>; scale?: number }) {
  const max = scale ?? flow.total ?? flow.subtotal;
  return (
    <div className="costBar" aria-hidden="true">
      {[flow.interest, flow.principal, flow.fee].map((v, i) => (
        <i key={i} style={{ width: max && v ? (100 * v) / max + "%" : "0%" }} />
      ))}
    </div>
  );
}
export function Assumptions({
  preview = false,
  label = "Adjust assumptions",
}: {
  preview?: boolean;
  label?: string;
}) {
  const { plan, revise, bid, report } = useWorkspace();
  const [draft, change] = useState<Plan>();
  const result = draft && preview ? cashFlow(bid, report.input.monthly_fee, draft) : null;
  return (
    <>
      <button className="link planEdit" onClick={() => change(plan)}>
        <Icon name="edit" size={14} /> {label}
      </button>
      {draft && (
        <Modal title="Your scenario" close={() => change(undefined)}>
          {result ? (
            <div className="previewTotal">
              <small>First month · {kr(bid)} test bid</small>
              <output>
                {kr(result.total ?? result.subtotal)}
                {result.total === null ? " + fee" : "/mo"}
              </output>
              <CostBar flow={result} />
            </div>
          ) : (
            <p>Set your purchase ceiling and the terms for estimating monthly payments.</p>
          )}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              revise(draft);
              change(undefined);
            }}
          >
            {(
              [
                ["ceiling", "Purchase ceiling", 1000000, 20000000, 100000],
                ["deposit", "Down payment", 0, 100, 1],
                ["rate", "Annual interest", 0, 15, 0.05],
                ["amortisation", "Annual repayment", 0, 10, 0.25],
              ] as const
            ).map(([field, label, min, max, step]) => (
              <label key={field} className="planField">
                {label}
                <b>{field === "ceiling" ? kr(draft[field]) : draft[field] + "%"}</b>
                <input
                  type="range"
                  style={{
                    backgroundSize: (100 * (draft[field] - min)) / (max - min) + "% 3px, 100% 3px",
                  }}
                  min={min}
                  max={max}
                  step={step}
                  value={draft[field]}
                  aria-label={label}
                  aria-valuetext={field === "ceiling" ? kr(draft[field]) : draft[field] + "%"}
                  onChange={(event) => change({ ...draft, [field]: Number(event.target.value) })}
                />
              </label>
            ))}
            <small>
              Applies to all homes in this tab. Repayment uses the original loan. Changing the
              ceiling updates the budget and bid comparisons without changing the valuation.
            </small>
            <div className="formActions">
              <button className="link" type="button" onClick={() => change(initialPlan)}>
                Use defaults
              </button>
              <button className="primary">
                Apply scenario <Icon name="check" />
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
export function PlanLabel() {
  const { plan } = useWorkspace();
  return (
    <small>
      {plan === initialPlan ? "Assumed" : "Scenario"} · {plan.deposit}% down · {plan.rate}% interest
      · {plan.amortisation}% repayment
    </small>
  );
}
export function Monthly() {
  const { plan, bid, report } = useWorkspace();
  const flow = cashFlow(bid, report.input.monthly_fee, plan);
  return (
    <section className="monthly" aria-label="Monthly payments">
      <div>
        <div className="eyebrow">First month　/　At your test bid</div>
        <h2>
          {kr(flow.total ?? flow.subtotal)}
          <em>{flow.total === null ? " + unknown fee" : " / month"}</em>
        </h2>
        <PlanLabel />
        <div className="planActions">
          <Assumptions preview />
        </div>
      </div>
      <div className="monthlyDetail">
        <div className="costLabels">
          {[
            ["Interest", flow.interest],
            ["Repayment", flow.principal],
            ["Monthly fee", flow.fee],
          ].map(([label, v]) => (
            <div key={label}>
              <small>{label}</small>
              <b>{typeof v === "number" ? kr(v) : "Unknown"}</b>
            </div>
          ))}
        </div>
        <CostBar flow={flow} />
        <p>
          <b>{kr(flow.cash)} down</b> · {million(flow.loan)} M kr loan. At{" "}
          {+(plan.rate + 1).toFixed(2)}% interest, payments would rise by {kr(flow.stress)} per
          month.
        </p>
        <small>
          Before tax relief, utilities and insurance. Repayment reduces your debt. Verify terms with
          your lender.
        </small>
      </div>
    </section>
  );
}
