import { describe, expect, it } from 'vitest';
import { yearFigures, yearMonths, monthFigures, combinedFigures } from './yearSummary.js';

const today = new Date(2026, 10, 29);
const data = {
  transactions: [{ type: 'income', amount: 15000, date: '2026-10-05' }, { type: 'expense', cat: 'מזון', amount: 4000, date: '2026-11-02' }],
  budgets: { 'מזון': 2000 },
  fixed_expenses: [{ id: 'קרן השתלמות', amount: 1000, savings: true, fromSalary: true }],
  settings: { incomeSources: [{ name: 'משכורת', amount: 15000 }], customFixedCats: ['קרן השתלמות'], planHistory: { budgets: { 'מזון': { '0000-00': 1000, '2026-11': 2000 } }, fixed: {}, savings: {} } }
};

describe('yearSummary', () => {
  it('starts at the first recorded month and stops at the current one', () => {
    expect(yearMonths(data.transactions, 2026, today)).toEqual([9, 10]);
  });

  it('adds each month with its own budget instead of multiplying', () => {
    const year = yearFigures(data, 2026, 'personal', null, today);
    expect(year.plan.variable).toBe(3000);
    expect(year.plan.income).toBe(30000);
    expect(year.actual.income).toBe(15000);
  });

  it('keeps a salary funded saving out of the planned expenses', () => {
    const month = monthFigures(data, 2026, 10, 'personal', today);
    expect(month.plan.fixed).toBe(0);
    expect(month.plan.savings).toBe(0);
  });
});

describe('combinedFigures', () => {
  const personal = { settings: { incomeSources: [{ name: 'משכורת מהעסק', amount: 8000, fromBusiness: true }, { name: 'שכר', amount: 5000 }] }, transactions: [] };
  const business = { settings: { incomeSources: [{ name: 'לקוחות', amount: 30000 }] }, fixed_expenses: [{ id: 'משכורת לחשבון הבית', amount: 8000 }], transactions: [] };

  it('counts the salary passed from the business only once', () => {
    const { plan } = combinedFigures(personal, business, 2026, 10, new Date(2026, 10, 15));
    expect(plan.transfer).toBe(8000);
    expect(plan.both.income).toBe(35000);
    expect(plan.both.expenses).toBe(plan.personal.expenses + plan.business.expenses - 8000);
    expect(plan.both.balance).toBe(plan.personal.balance + plan.business.balance);
  });
});
