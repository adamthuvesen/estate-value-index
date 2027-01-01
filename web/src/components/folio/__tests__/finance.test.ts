import { cashFlow, initialPlan } from "../finance";

test("the first payment includes the monthly fee, interest and principal on the initial loan", () => {
  const plan = { ...initialPlan, deposit: 25, rate: 4, amortisation: 2 };
  const result = cashFlow(8000000, "3250", plan);
  expect(result).toEqual({
    cash: 2000000,
    loan: 6000000,
    interest: 20000,
    principal: 10000,
    subtotal: 30000,
    fee: 3250,
    total: 33250,
    stress: 5000,
  });
  const higher = cashFlow(8000000, "3250", { ...plan, rate: 5 });
  expect(higher.subtotal - result.subtotal).toBe(result.stress);
  expect(cashFlow(8000000, "3250", { ...plan, ceiling: 6000000 })).toEqual(result);
});
test("distinguishes an unknown fee from a verified zero", () => {
  for (const fee of ["", " ", "unknown", "-500"]) {
    const result = cashFlow(6000000, fee, initialPlan);
    expect(result.fee).toBeNull();
    expect(result.total).toBeNull();
    expect(result.subtotal).toBe(22000);
  }
  expect(cashFlow(6000000, "0", initialPlan).total).toBe(22000);
});
test("a cash purchase has no loan payment or interest sensitivity", () => {
  expect(cashFlow(7200000, "3000", { ...initialPlan, deposit: 100 })).toMatchObject({
    loan: 0,
    interest: 0,
    principal: 0,
    stress: 0,
    total: 3000,
  });
});
