import { describe, expect, it } from 'vitest';
import { activeLoans, loanInMonth, loansTotal, monthKeyOf, opLabel, restorePayload, tableLabel } from './historyMath.js';

describe('historyMath', () => {
  it('sums only open, visible loans', () => {
    const loans = [{ monthly: 658 }, { monthly: 2000 }, { monthly: 500, closed: true }, { monthly: 300, hidden: true }, { monthly: 'x' }];
    expect(loansTotal(loans)).toBe(2658);
    expect(activeLoans(loans)).toHaveLength(3);
  });

  it('reads the loan as it was in the month it was saved', () => {
    const loan = { monthly: 500, remaining: 1000, asOf: '2026-12-10', schedule: { '2026-12': 0, '2027-01': 500 }, deferShown: { '2026-12': 1000 } };
    expect(loanInMonth(loan, '2026-12')).toEqual({ monthly: 0, remaining: 1000 });
    expect(loanInMonth(loan, '2027-01')).toEqual({ monthly: 500, remaining: 500 });
    expect(loansTotal([loan], '2026-12')).toBe(0);
    expect(monthKeyOf('2026-12-15T10:00:00')).toBe('2026-12');
    expect(monthKeyOf('nope')).toBeNull();
  });

  it('survives a missing loans list', () => {
    expect(loansTotal(null)).toBe(0);
    expect(loansTotal(undefined)).toBe(0);
  });

  it('keeps the restore payload free of identity and business fields', () => {
    const row = { id: 5, advisor_id: 'a', client_id: 'c', updated_at: 't', business: { x: 1 }, last_upload_error: 'e', transactions: [1], skip_auto: false, auto_frozen: null };
    expect(restorePayload(row)).toEqual({ transactions: [1], skip_auto: false, auto_frozen: null });
    expect(restorePayload(null)).toEqual({});
  });

  it('labels tables and operations', () => {
    expect(tableLabel('advisor_tasks')).toBe('משימה');
    expect(tableLabel('other')).toBe('רשומה');
    expect(opLabel('DELETE')).toBe('נמחק');
    expect(opLabel('UPDATE')).toBe('עודכן');
  });
});
