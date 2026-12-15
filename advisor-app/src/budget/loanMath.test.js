import { describe, it, expect } from 'vitest';
import { loanMonthsLeft } from './monthUtils.js';
import { loanAt, scheduleLoanMonthly, loanMoneyPatch, loanEditPatch, deferLoanPatch, steadyPayment } from './loanMath.js';

const loan = { id: 'l', monthly: 2000, remaining: 4000, asOf: '2026-11-10', schedule: { '2026-12': 1500 } };

describe('loanAt', () => {
  it('keeps the entered month and walks the balance down by each month payment', () => {
    expect(loanAt(loan, '2026-11')).toEqual({ monthly: 2000, remaining: 4000, ended: false });
    expect(loanAt(loan, '2026-12')).toEqual({ monthly: 1500, remaining: 2500, ended: false });
    expect(loanAt(loan, '2027-01')).toEqual({ monthly: 1500, remaining: 1000, ended: false });
    expect(loanAt(loan, '2027-02')).toEqual({ monthly: 1000, remaining: 0, ended: false });
    expect(loanAt(loan, '2027-03')).toEqual({ monthly: 0, remaining: 0, ended: true });
  });
  it('takes interest out of the payment before lowering the balance', () => {
    const result = loanAt({ monthly: 1000, remaining: 12000, rate: 12, asOf: '2026-11-01' }, '2026-12');
    expect(result.remaining).toBe(11120);
  });
  it('leaves a loan without a reported balance flat', () => {
    expect(loanAt({ monthly: 700, remaining: null }, '2027-06')).toEqual({ monthly: 700, remaining: null, ended: false });
  });
  it('starts counting down only after November 2026 for older balances', () => {
    expect(loanAt({ monthly: 500, remaining: 3000, asOf: '2025-03-01' }, '2026-11').remaining).toBe(3000);
    expect(loanAt({ monthly: 500, remaining: 3000, asOf: '2025-03-01' }, '2026-12').remaining).toBe(2500);
  });
});

describe('loanMoneyPatch', () => {
  const prior = { monthly: 2000, remaining: 4000, asOf: '2026-11-10', schedule: { '2026-12': 1500 } };
  const january = '2027-01-05';
  const shown = { monthly: '1500', remaining: '1000', asOf: '2026-11-10' };
  it('keeps the stored anchor when no money field changed', () => {
    expect(loanMoneyPatch(prior, shown, january)).toEqual({});
  });
  it('restarts from a new balance reported by the bank', () => {
    expect(loanMoneyPatch(prior, { ...shown, remaining: '900' }, january))
      .toEqual({ monthly: 1500, remaining: 900, asOf: january, schedule: {} });
  });
  it('recomputes the balance when only the current payment changes', () => {
    const patch = loanMoneyPatch(prior, { ...shown, monthly: '500' }, january);
    expect(loanAt({ ...prior, ...patch }, '2027-01')).toMatchObject({ monthly: 500, remaining: 2000 });
  });
  it('can change the current payment twice without leaving the balance off', () => {
    const once = { ...prior, ...loanMoneyPatch(prior, { ...shown, monthly: '2000' }, january) };
    const twice = { ...once, ...scheduleLoanMonthly(once, '2027-01', 1500) };
    expect(loanAt(twice, '2027-01')).toMatchObject({ monthly: 1500, remaining: 1000 });
  });
  it('keeps the payment when only the balance changes in the last payment month', () => {
    const last = { monthly: 900, remaining: 1000, asOf: '2026-11-20' };
    const patch = loanMoneyPatch(last, { monthly: '900', remaining: '5000', asOf: '2026-11-20' }, january);
    expect(patch).toMatchObject({ monthly: 900, remaining: 5000 });
  });
  it('re-anchors at the shown balance when only the rate changes', () => {
    expect(loanMoneyPatch(prior, { ...shown, rate: '12' }, january)).toMatchObject({ remaining: 1000, asOf: january });
  });
  it('stamps a new loan with today', () => {
    expect(loanMoneyPatch(null, { monthly: '300', remaining: '', asOf: '' }, january))
      .toEqual({ monthly: 300, remaining: null, asOf: january });
  });
});

describe('loanEditPatch from a future month', () => {
  const prior = { monthly: 2000, remaining: 4000, asOf: '2026-11-29', schedule: {} };
  const today = '2026-11-29';
  it('changes the payment from that month without touching the current one', () => {
    const patch = loanEditPatch(prior, { monthly: '1500', remaining: '2500', asOf: '2026-11-29' }, '2026-12', today);
    expect(patch).toEqual({ schedule: { '2026-12': 1500 } });
    expect(loanAt({ ...prior, ...patch }, '2026-11').monthly).toBe(2000);
    expect(loanAt({ ...prior, ...patch }, '2026-12')).toMatchObject({ monthly: 1500, remaining: 2500 });
  });
  it('writes nothing when the payment of that month did not change', () => {
    expect(loanEditPatch(prior, { monthly: '2000', remaining: '2000', asOf: '2026-11-29' }, '2026-12', today)).toEqual({});
  });
  it('starts a new loan only from that month', () => {
    const patch = loanEditPatch(null, { monthly: '300', remaining: '900', asOf: '' }, '2026-12', today);
    expect(loanAt(patch, '2026-11').monthly).toBe(0);
    expect(loanAt(patch, '2026-12').monthly).toBe(300);
  });
  it('edits the current month as before', () => {
    expect(loanEditPatch(prior, { monthly: '1800', remaining: '4000', asOf: '2026-11-29' }, '2026-11', today))
      .toEqual({ schedule: { '2026-11': 1800 } });
  });
});

describe('scheduleLoanMonthly', () => {
  const today = new Date(2026, 10, 29);
  it('records a future month without touching the current payment', () => {
    expect(scheduleLoanMonthly({ monthly: 2000, remaining: 4000, asOf: '2026-11-10' }, '2026-12', 1500, today))
      .toEqual({ schedule: { '2026-12': 1500 } });
  });
  it('changes the current month without moving the reported balance', () => {
    const loan = { monthly: 2000, remaining: 4000, asOf: '2026-11-10' };
    const patch = scheduleLoanMonthly(loan, '2026-11', 1800);
    expect(patch).toEqual({ schedule: { '2026-11': 1800 } });
    expect(loanAt({ ...loan, ...patch }, '2026-11')).toMatchObject({ monthly: 1800, remaining: 4000 });
  });
});

describe('loanPayment', () => {
  it('pays the balance off in the given number of months', async () => {
    const { loanPayment } = await import('./loanMath.js');
    expect(loanPayment(1200, 0, 12)).toBe(100);
    expect(loanPayment('100000', '6', '60')).toBe(1933.29);
    expect(loanPayment(1000, 5, '')).toBe(0);
  });
});

describe('deferLoanPatch', () => {
  it('skips this month, resumes next month and moves the end one month later', () => {
    const patch = deferLoanPatch({ monthly: 500, remaining: 3000, asOf: '2026-11-01', monthsLeft: 6 }, '2026-12');
    expect(patch).toEqual({ schedule: { '2026-12': 0, '2027-01': 500 }, deferShown: { '2026-12': 2500 } });
    const deferred = { monthly: 500, remaining: 3000, asOf: '2026-11-01', ...patch };
    expect(loanAt(deferred, '2026-12').monthly).toBe(0);
    expect(loanAt(deferred, '2026-12').remaining).toBe(2500);
    expect(loanAt(deferred, '2027-01').remaining).toBe(2000);
    const counted = { monthsLeft: 1, monthsLeftAnchor: '2026-12', deferShown: { '2026-12': 500 } };
    expect([loanMonthsLeft(counted, '2026-12'), loanMonthsLeft(counted, '2027-01'), loanMonthsLeft(counted, '2027-02')]).toEqual([1, 1, 0]);
    expect(loanAt(deferred, '2027-01').monthly).toBe(500);
  });
  it('keeps the balance that was shown before the deferral and lets the next month pay it', () => {
    const l = { monthly: 500, remaining: 1000, asOf: '2026-11-04', monthsLeft: 2, monthsLeftAnchor: '2026-11' };
    expect(loanAt(l, '2026-12').remaining).toBe(500);
    const deferred = { ...l, ...deferLoanPatch(l, '2026-12') };
    expect(['2026-12', '2027-01', '2027-02'].map(k => loanAt(deferred, k).remaining)).toEqual([500, 0, 0]);
    expect(['2026-12', '2027-01'].map(k => loanAt(deferred, k).monthly)).toEqual([0, 500]);
  });
  it('brings the balance and the count back when the payment is restored for that month', () => {
    const l = { monthly: 500, remaining: 3000, asOf: '2026-11-01', monthsLeft: 6, monthsLeftAnchor: '2026-12' };
    const deferred = { ...l, ...deferLoanPatch(l, '2026-12') };
    const back = { ...deferred, ...loanEditPatch(deferred, { monthly: '500', remaining: String(loanAt(deferred, '2026-12').remaining), asOf: deferred.asOf }, '2026-12', '2026-12-10') };
    expect(back.deferShown?.['2026-12']).toBeUndefined();
    expect(loanAt(back, '2026-12').monthly).toBe(500);
    expect(loanAt(back, '2026-12').remaining).toBe(2500);
  });
  it('keeps the debt when the last payment is deferred', () => {
    const l = { monthly: 500, remaining: 500, asOf: '2026-11-04' };
    const d = { ...l, ...deferLoanPatch(l, '2026-12') };
    expect(['2026-12', '2027-01'].map(k => loanAt(d, k).remaining)).toEqual([500, 0]);
  });
  it('holds the balance through two deferrals in a row', () => {
    const l = { monthly: 500, remaining: 1000, asOf: '2026-12-10' };
    const first = { ...l, ...deferLoanPatch(l, '2026-12') };
    const second = { ...first, ...deferLoanPatch(first, '2027-01') };
    expect(['2026-12', '2027-01', '2027-02', '2027-03'].map(k => loanAt(second, k).remaining)).toEqual([1000, 1000, 500, 0]);
  });
  it('adds the payment to a month that already has its own amount', () => {
    const l = { monthly: 500, remaining: 3000, asOf: '2026-12-10', schedule: { '2027-01': 300 } };
    const d = { ...l, ...deferLoanPatch(l, '2026-12') };
    expect(d.schedule).toEqual({ '2026-12': 0, '2027-01': 800, '2027-02': 300 });
  });
  it('records the pause for a loan without a balance', () => {
    const l = { monthly: 500, monthsLeft: 3, monthsLeftAnchor: '2026-11' };
    const d = { ...l, ...deferLoanPatch(l, '2026-12') };
    expect(d.deferShown).toEqual({ '2026-12': 0 });
    expect(loanMonthsLeft(d, '2027-01')).toBe(2);
  });
  it('drops a later held balance when an earlier payment changes', () => {
    const l = { monthly: 100, remaining: 1000, asOf: '2026-12-10' };
    const d = { ...l, ...deferLoanPatch(l, '2027-01') };
    const edited = { ...d, ...loanEditPatch(d, { monthly: '400', remaining: '1000', asOf: d.asOf }, '2026-12', '2026-12-15') };
    expect(edited.deferShown?.['2027-01']).toBeUndefined();
    const jan = loanAt(edited, '2027-01').remaining, dec = loanAt(edited, '2026-12').remaining;
    expect(jan).toBeLessThanOrEqual(dec);
  });
  it('reports the regular payment for a deferred month', () => {
    const l = { monthly: 500, remaining: 3000, asOf: '2026-12-10' };
    const d = { ...l, ...deferLoanPatch(l, '2026-12') };
    expect(loanAt(d, '2026-12').monthly).toBe(0);
    expect(steadyPayment(d, '2026-12')).toBe(500);
    expect(steadyPayment(l, '2026-12')).toBe(500);
  });
  it('rolls over the year and does nothing when no payment is due', () => {
    expect(deferLoanPatch({ monthly: 500 }, '2026-12').schedule['2027-01']).toBe(500);
    expect(deferLoanPatch({ monthly: 0 }, '2026-12')).toBeNull();
  });
});
