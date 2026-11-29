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
  it('writes nothing when there is nothing to change', () => {
    expect(planSave({ settings: {} }, () => null)).toBe(null);
  });
});
