import { describe, it, expect, vi } from 'vitest';

vi.mock('../supabaseClient.js', () => ({ supabase: {} }));

const { planSave } = await import('./useClientBudget.js');

const name = 'החזר הלוואות + חיוב קבוע';
const data = { budgets: {}, fixed_expenses: [], loans: [{ id: 'l', monthly: 500 }], insurances: [], settings: {} };
const today = new Date();
const month = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;

describe('planSave on the first save with a history', () => {
  it('counts source amounts that were never stored as part of the earlier months', () => {
    const patch = planSave(data, {});
    expect(patch.settings.planHistory.fixed[name]).toEqual({ '0000-00': 500 });
    expect(patch.fixed_expenses.find(row => row.id === name).amount).toBe(500);
  });
  it('keeps an item added by that save out of the earlier months', () => {
    const patch = planSave(data, { loans: [...data.loans, { id: 'n', monthly: 300 }] });
    expect(patch.settings.planHistory.fixed[name]).toEqual({ '0000-00': 500, [month]: 800 });
  });
  it('puts the cosmetics and gifts calculators into this month budget and leaves a built month alone', () => {
    const next = `${today.getFullYear() + 1}-01`;
    const built = { budgets: { 'תספורת וקוסמטיקה': 100, 'מתנות לאירועים ולשמחות': 50 }, fixed_expenses: [], settings: { planApplied: month, planHistory: { fixed: {}, budgets: { 'תספורת וקוסמטיקה': { '0000-00': 100, [next]: 100 }, 'מתנות לאירועים ולשמחות': { '0000-00': 50, [next]: 50 } } } } };
    const patch = planSave(built, { grooming: [{ monthly: 120 }, { monthly: 80 }], events: [{ annual: 1200 }] });
    expect(patch.budgets).toMatchObject({ 'תספורת וקוסמטיקה': 200, 'מתנות לאירועים ולשמחות': 100 });
    expect(patch.settings.planHistory.budgets['תספורת וקוסמטיקה']).toEqual({ '0000-00': 100, [month]: 200, [next]: 100 });
    expect(planSave(built, { grooming: [] }).budgets['תספורת וקוסמטיקה']).toBeUndefined();
    expect(planSave({ ...built, businessMode: true }, { grooming: [{ monthly: 120 }] }).budgets?.['תספורת וקוסמטיקה']).not.toBe(120);
  });
  it('writes nothing when there is nothing to change', () => {
    expect(planSave({ settings: {} }, () => null)).toBe(null);
  });
});
