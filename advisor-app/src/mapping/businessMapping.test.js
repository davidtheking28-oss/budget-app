import { describe, expect, it } from 'vitest';
import { computeExpenseTypeBreakdown, computeMappingRows, manualMonthly } from './mappingMath.js';
import { BUSINESS_FIXED_KEYS } from './mappingTemplates.js';
import { linkedFixedBudgetPatch } from '../budget/useClientBudget.js';

const row = extra => ({ id: 1, manual: true, type: 'expense', category: 'סחורה', amount: 900, ...extra });

describe('typed and calculator amounts', () => {
  it('keeps a typed amount monthly and spreads only a calculator sum over three months', () => {
    expect([manualMonthly(row({ monthly: true })), manualMonthly(row())]).toEqual([900, 300]);
    expect(computeMappingRows([row({ monthly: true })]).expense[0]).toMatchObject({ amount: 900, monthly: true });
  });
});

describe('business mapping', () => {
  it('counts the business fixed list as fixed', () => {
    expect(computeExpenseTypeBreakdown({ 'רואה חשבון': 500, 'סחורה': 200 }, BUSINESS_FIXED_KEYS).map(p => [p.name, p.value])).toEqual([['קבועות', 500], ['משתנות', 200]]);
  });
  it('syncs business fixed expenses to the budget but not simulations or variable ones', () => {
    const mapping = { transactions: [
      row({ monthly: true, category: 'רואה חשבון', amount: 500 }),
      row({ id: 2, monthly: true, category: 'סימולציה 1 לסגירת הלוואות', amount: 700 }),
      row({ id: 3, monthly: true })
    ] };
    expect(linkedFixedBudgetPatch({ businessMode: true }, mapping).budgets).toEqual({ 'רואה חשבון': 500 });
  });
  it('never turns a personal category with a business name into a fixed one', () => {
    expect(linkedFixedBudgetPatch({}, { transactions: [row({ monthly: true, category: 'שכירות' })] })).toBeNull();
  });
});
