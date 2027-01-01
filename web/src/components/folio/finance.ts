export interface Plan {
  deposit: number;
  rate: number;
  amortisation: number;
  ceiling: number;
}
export const initialPlan: Plan = { deposit: 20, rate: 3.5, amortisation: 2, ceiling: 9000000 };
// First month only. Annual percentages apply to the initial loan before tax effects.
export function cashFlow(price: number, fee: string, plan: Plan) {
  const cash = (price * plan.deposit) / 100;
  const loan = price - cash;
  const interest = (loan * plan.rate) / 1200;
  const principal = (loan * plan.amortisation) / 1200;
  const dues = fee.trim() !== "" && Number.isFinite(+fee) && +fee >= 0 ? +fee : null;
  const subtotal = interest + principal;
  return {
    cash,
    loan,
    interest,
    principal,
    fee: dues,
    subtotal,
    total: dues === null ? null : subtotal + dues,
    stress: loan / 1200,
  };
}
