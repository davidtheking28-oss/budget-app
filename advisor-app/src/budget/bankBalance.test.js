import { describe, expect, it } from 'vitest';
import { bankProgress } from './bankBalance.js';

const today = new Date(2027, 0, 15);
const tx = (type, amount, date, cat = 'מזון') => ({ type, amount, date, cat });
const data = {
  bank_start: { amount: 10000, month: '2026-11' },
  transactions: [
    tx('income', 12000, '2026-11-05'), tx('expense', 9000, '2026-11-20'),
    tx('income', 12000, '2026-12-05'), tx('expense', 8000, '2026-12-10'), tx('saving', 1000, '2026-12-11', 'הוראת קבע לחסכון'),
    tx('expense', 500, '2027-01-03')
  ]
};

describe('bankProgress', () => {
  it('updates the balance on the first of each month, across a year', () => {
    const result = bankProgress(data, 'personal', today);
    expect(result.points.map(p => [p.key, p.balance])).toEqual([['2026-11', 10000], ['2026-12', 13000], ['2027-01', 16000]]);
    expect(result).toMatchObject({ balance: 16000, change: 6000, months: 2, pace: 3000 });
  });

  it('keeps the running month out of the balance', () => {
    expect(bankProgress(data, 'personal', today).thisMonth).toBe(-500);
  });

  it('can go below zero and counts an empty month as no change', () => {
    const result = bankProgress({ bank_start: { amount: 100, month: '2026-11' }, transactions: [tx('expense', 400, '2026-11-02')] }, 'personal', today);
    expect(result.points.map(p => p.balance)).toEqual([100, -300, -300]);
  });

  it('follows a correction made to an earlier month', () => {
    const fixed = { ...data, transactions: [...data.transactions, tx('expense', 700, '2026-11-25')] };
    expect(bankProgress(fixed, 'personal', today).balance).toBe(15300);
  });

  it('has no pace before a month has ended', () => {
    const result = bankProgress({ bank_start: { amount: 500, month: '2027-01' } }, 'personal', today);
    expect(result).toMatchObject({ balance: 500, months: 0, pace: null });
  });

  it('ignores money that was taken from the salary before it reached the account', () => {
    const salary = {
      bank_start: { amount: 0, month: '2026-12' },
      fixed_expenses: [{ id: 'קרן השתלמות', amount: 1000, savings: true, fromSalary: true }],
      transactions: [tx('income', 5000, '2026-12-01'), tx('saving', 1000, '2026-12-01', 'קרן השתלמות')]
    };
    expect(bankProgress(salary, 'personal', today).balance).toBe(5000);
  });

  it('returns nothing without a starting point or with a future one', () => {
    expect(bankProgress({}, 'personal', today)).toBeNull();
    expect(bankProgress({ bank_start: { amount: 1, month: '2027-02' } }, 'personal', today)).toBeNull();
  });
});
