import { describe, expect, it } from 'vitest';
import { relevantRows, summaryNow, summaryStart } from './startSummary.js';

const today = new Date(2026, 11, 15);
const manual = (type, category, amount) => ({ type, category, amount, manual: true, monthly: true, source_month: 'manual' });
const mapping = { transactions: [manual('income', 'משכורת', 10000), manual('expense', 'מזון לבית', 3000), manual('expense', 'הוראת קבע לחסכון', 500)] };
const empty = { transactions: [], budgets: {}, fixed_expenses: [], loans: [], assets: [], settings: {} };

describe('startSummary', () => {
  it('prefills the start from the mapping and keeps savings out of expenses', () => {
    const start = summaryStart({ ...empty, bank_start: { amount: -1200, month: '2026-09' } }, mapping, 'personal', today);
    expect(start).toEqual({ income: 10000, expenses: 3000, savings: 500, loans: 0, bank: -1200, netWorth: null });
  });

  it('prefills the start from the oldest archived mapping', () => {
    const archived = { ...mapping, snapshots: [{ transactions: [manual('expense', 'מזון לבית', 4200)] }] };
    const start = summaryStart(empty, archived, 'personal', today);
    expect(start.expenses).toBe(4200);
    expect(start.income).toBeNull();
  });

  it('averages the finished months that have expenses, without the current one', () => {
    const tx = (date, type, amount) => ({ date, type, amount, cat: type === 'income' ? 'משכורת' : 'מזון לבית', desc: 'x' });
    const data = { ...empty, transactions: [tx('2026-10-05', 'income', 9000), tx('2026-10-06', 'expense', 2000), tx('2026-11-05', 'income', 11000), tx('2026-11-06', 'expense', 4000), tx('2026-12-02', 'expense', 9999)], assets: [{ amount: 5000 }] };
    const { values, source } = summaryNow(data, mapping, 'personal', today);
    expect(values).toMatchObject({ income: 10000, expenses: 3000, savings: 0, netWorth: 5000, bank: null });
    expect(source).toContain('אוקטובר 2026, נובמבר 2026');
  });

  it('uses the declared income sources when no income was recorded', () => {
    const data = { ...empty, transactions: [{ date: '2026-11-06', type: 'expense', amount: 100, cat: 'מזון לבית', desc: 'x' }], settings: { incomeSources: [{ name: 'משכורת', amount: 8000 }] } };
    const { values, source } = summaryNow(data, null, 'personal', today);
    expect(values.income).toBe(8000);
    expect(source).toContain('מקורות ההכנסה');
  });

  it('leaves out rows with nothing to show, such as loans a client does not have', () => {
    const now = { income: 10000, expenses: 3000, savings: 0, loans: 0, bank: 0, netWorth: null };
    expect(relevantRows(null, now).map(row => row.key)).toEqual(['income', 'expenses', 'bank']);
    expect(relevantRows({ loans: 900 }, now).map(row => row.key)).toContain('loans');
  });

  it('falls back to the current mapping, and to empty values without one', () => {
    expect(summaryNow(empty, mapping, 'personal', today).values).toMatchObject({ income: 10000, expenses: 3000, savings: 500 });
    expect(summaryNow(empty, null, 'personal', today).values).toMatchObject({ income: null, expenses: null, savings: null, netWorth: null });
  });
});
