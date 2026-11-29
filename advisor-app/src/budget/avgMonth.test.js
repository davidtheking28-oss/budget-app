import { describe, it, expect } from 'vitest';
import { avgMonthFromPlan, avgMonthTotals, avgMonthFor, withAvgMonth } from './avgMonth.js';

describe('average month copied from the budget', () => {
  const incomes = [{ name: 'שכר', amount: '9000' }, { name: 'בונוס', amount: '' }];
  const fixed = [{ name: 'דיור', amount: '4000' }, { name: 'הוראת קבע לחסכון', amount: '500', savings: true }, { name: 'ביטוחים', amount: '0' }];
  const variable = [{ name: 'מזון לבית', amount: '1800' }, { name: 'תחביבים', amount: '' }];

  it('keeps only the rows that have an amount', () => {
    const snap = avgMonthFromPlan(incomes, fixed, variable, '2026-11', new Date('2026-11-29T10:00:00Z'));
    expect(snap.from).toBe('2026-11');
    expect(snap.copiedAt).toBe('2026-11-29T10:00:00.000Z');
    expect(snap.rows).toEqual([
      { kind: 'income', name: 'שכר', amount: 9000 },
      { kind: 'fixed', name: 'דיור', amount: 4000 },
      { kind: 'fixed', name: 'הוראת קבע לחסכון', amount: 500, savings: true },
      { kind: 'variable', name: 'מזון לבית', amount: 1800 }
    ]);
  });

  it('adds up what is left after removing rows', () => {
    const snap = avgMonthFromPlan(incomes, fixed, variable, '2026-11');
    expect(avgMonthTotals(snap)).toEqual({ income: 9000, fixed: 4500, variable: 1800, savings: 500, flow: 2700 });
    const trimmed = { ...snap, rows: snap.rows.filter(r => r.name !== 'מזון לבית') };
    expect(avgMonthTotals(trimmed).flow).toBe(4500);
  });
});

describe('each month keeps its own copy', () => {
  it('finds the copy only in the month it was made for', () => {
    const snap = { from: '2026-11', rows: [] };
    expect(avgMonthFor({ avgMonths: { '2026-11': snap } }, '2026-11')).toBe(snap);
    expect(avgMonthFor({ avgMonths: { '2026-11': snap } }, '2026-12')).toBe(null);
    expect(avgMonthFor({ avgMonths: { '2026-11': null } }, '2026-11')).toBe(null);
    expect(avgMonthFor({}, '2026-11')).toBe(null);
  });

  it('writes a month without touching the others', () => {
    const other = { from: '2026-10', rows: [] };
    expect(withAvgMonth({ avgMonths: { '2026-10': other } }, '2026-11', { from: '2026-11', rows: [] })).toEqual({ '2026-10': other, '2026-11': { from: '2026-11', rows: [] } });
    expect(withAvgMonth({ avgMonths: { '2026-10': other } }, '2026-10', null)).toEqual({ '2026-10': null });
  });
});
