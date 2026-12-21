import { describe, expect, it } from 'vitest';
import { yearFigures, yearMonths, monthFigures, combinedFigures, combinedYearFigures, combinedRows } from './yearSummary.js';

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
  it('counts an income marked as coming from the business once, whatever its name and amount', () => {
    const home = { settings: { incomeSources: [{ name: 'משיכה', amount: 7000, ofBusiness: true }, { name: 'שכר', amount: 5000 }] }, transactions: [] };
    const firm = { settings: { incomeSources: [{ name: 'לקוחות', amount: 11000 }] }, transactions: [] };
    const { plan } = combinedFigures(home, firm, 2026, 11, new Date(2026, 11, 15));
    expect([plan.transfer, plan.personal.income]).toEqual([7000, 12000]);
  });
  const personal = { settings: { incomeSources: [{ name: 'משכורת מהעסק', amount: 8000, fromBusiness: true }, { name: 'שכר', amount: 5000 }] }, transactions: [] };
  const business = { settings: { incomeSources: [{ name: 'לקוחות', amount: 30000 }] }, fixed_expenses: [{ id: 'משכורת לחשבון הבית', amount: 8000 }], transactions: [] };

  it('counts the salary passed from the business only once', () => {
    const { plan } = combinedFigures(personal, business, 2026, 10, new Date(2026, 10, 15));
    expect(plan.transfer).toBe(8000);
    expect(plan.both.income).toBe(35000);
    expect(plan.both.expenses).toBe(plan.personal.expenses + plan.business.expenses - 8000);
    expect(plan.both.balance).toBe(plan.personal.balance + plan.business.balance);
  });

  const day = new Date(2026, 11, 21);
  const firm = {
    settings: { incomeSources: [{ name: 'לקוחות', amount: 11000 }], customFixedCats: ['פנסיה'] },
    fixed_expenses: [{ id: 'שכירות', amount: 1155 }, { id: 'פנסיה', amount: 600, savings: true }],
    transactions: [{ type: 'income', desc: 'לקוחות', amount: 9860, date: '2026-12-03' }]
  };
  const house = (incomeSources, transactions = []) => ({ settings: { incomeSources }, fixed_expenses: [{ id: 'שכירות', amount: 3205 }], transactions });

  it('treats what is left in the business as the home income and counts it once', () => {
    const { plan } = combinedFigures(house([{ name: 'הכנסה', amount: 9245 }]), firm, 2026, 11, day);
    expect(plan.personal).toMatchObject({ income: 9245, expenses: 3205, balance: 6040 });
    expect(plan.business.balance).toBe(9245);
    expect(plan.both).toEqual({ income: 11000, expenses: 4360, savings: 600, balance: 6040 });
  });

  it('passes the actual business remainder home when nothing was recorded there yet', () => {
    const { actual } = combinedFigures(house([{ name: 'הכנסה', amount: 9245 }]), firm, 2026, 11, day);
    expect(actual.personal.income).toBe(actual.business.balance);
    expect(actual.both.income).toBe(9860);
    expect(actual.both.balance).toBe(actual.personal.balance);
  });

  it('keeps other home income and does not add a recorded transfer again', () => {
    const { plan, actual } = combinedFigures(house([{ name: 'שכר', amount: 5000 }, { name: 'הכנסה מהעסק', amount: 9000 }], [
      { type: 'income', desc: 'הכנסה מהעסק', amount: 8000, date: '2026-12-10' }, { type: 'income', desc: 'שכר', amount: 5000, date: '2026-12-10' }
    ]), firm, 2026, 11, day);
    expect(plan.personal.income).toBe(14000);
    expect(plan.both.income).toBe(16000);
    expect(actual.personal.income).toBe(13000);
    expect(actual.both.income).toBe(14860);
  });

  it('does not pass a business loss home as income', () => {
    const loss = { settings: { incomeSources: [{ name: 'לקוחות', amount: 1000 }] }, fixed_expenses: [{ id: 'שכירות', amount: 3000 }], transactions: [] };
    const { plan } = combinedFigures(house([{ name: 'שכר', amount: 5000 }]), loss, 2026, 11, day);
    expect(plan.personal.income).toBe(5000);
    expect(plan.both.balance).toBe(5000 - 3205 - 2000);
  });

  const shown = figures => Object.fromEntries(combinedRows(figures).map(r => [r.key, [r.plan, r.actual]]));

  it('follows the money from the business to what is left', () => {
    const figures = combinedFigures(house([{ name: 'הכנסה', amount: 9245 }]), firm, 2026, 11, day);
    const rows = shown(figures);
    expect(Object.keys(rows)).toEqual(['workIncome', 'workExpenses', 'workSavings', 'transfer', 'homeExpenses', 'balance']);
    expect(Object.values(rows).map(r => r[0])).toEqual([11000, -1155, -600, 9245, -3205, 6040]);
  });

  it('adds up in every case, including a salary, extra income and a loss', () => {
    const loss = { settings: { incomeSources: [{ name: 'לקוחות', amount: 1000 }] }, fixed_expenses: [{ id: 'שכירות', amount: 3000 }], transactions: [] };
    for (const [home, work] of [[personal, business], [house([{ name: 'שכר', amount: 5000 }, { name: 'הכנסה מהעסק', amount: 9000 }]), firm], [house([{ name: 'שכר', amount: 5000 }]), loss]]) {
      const rows = shown(combinedFigures(home, work, 2026, 11, day));
      const at = (key, side) => rows[key]?.[side] || 0;
      for (const side of [0, 1]) {
        expect(at('workIncome', side) + at('workExpenses', side) + at('workSavings', side) - at('transfer', side)).toBeCloseTo(at('workLeft', side));
        expect(at('transfer', side) + at('otherIncome', side) + at('homeExpenses', side) + at('homeSavings', side) + at('workLeft', side)).toBeCloseTo(at('balance', side));
      }
    }
  });
});

describe('combinedYearFigures', () => {
  it('adds the months of both sides into one year', () => {
    const today = new Date(2026, 11, 21);
    const home = { settings: { incomeSources: [{ name: 'שכר', amount: 5000 }] }, transactions: [{ type: 'income', desc: 'שכר', amount: 5000, date: '2026-11-10' }] };
    const work = { settings: { incomeSources: [{ name: 'לקוחות', amount: 9000 }] }, transactions: [{ type: 'income', desc: 'לקוחות', amount: 8000, date: '2026-12-03' }] };
    const year = combinedYearFigures(home, work, 2026, today);
    const months = [10, 11].map(m => combinedFigures(home, work, 2026, m, today));
    expect(year.actual.both.income).toBe(months[1].actual.both.income + 5000);
    expect(year.plan.both.balance).toBe(5000 + months[1].plan.both.balance);
  });

  it('has nothing to show for a future year', () => {
    expect(combinedYearFigures({}, {}, 2028, new Date(2026, 11, 21))?.plan.both.income || 0).toBe(0);
  });
});
