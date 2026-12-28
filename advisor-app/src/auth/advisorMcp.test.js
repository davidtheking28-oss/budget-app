import { describe, expect, it } from 'vitest';
import { budgetReport, callTool } from '../../../supabase/functions/advisor-mcp/tools.js';
import { monthSummary } from '../budget/budgetMath.js';

const data = { budgets: { 'מזון': 100 }, transactions: [{ id: 1, type: 'expense', cat: 'מזון', amount: 150, date: '2026-03-02' }] };

const fakeDb = (tables) => ({
  from: (table) => {
    let found = tables[table] || [];
    const query = {
      select: () => query,
      eq: (column, value) => { found = found.filter(row => !(column in row) || row[column] === value); return query; },
      in: (column, values) => { found = found.filter(row => values.includes(row[column])); return query; },
      neq: () => query, gte: () => query, order: () => query, limit: () => query,
      then: (resolve) => resolve({ data: found, error: null })
    };
    return query;
  }
});

const db = fakeDb({
  advisor_clients: [{ client_id: 'c1', name: 'לקוח', advisor_id: 'a', status: 'active' }],
  budget_data: [{ user_id: 'c1', ...data }, { user_id: 'other', ...data }]
});

describe('advisor connector tools', () => {
  it('matches the advisor app numbers', () => {
    const report = budgetReport(data, '2026-03');
    expect(report.expense).toBe(monthSummary(data, 2026, 2).expense);
    expect(report.over_budget).toEqual([{ category: 'מזון', limit: 100, spent: 150, over: 50 }]);
  });
  it('refuses a user who is not a client of this advisor', async () => {
    await expect(callTool(db, 'a', 'client_budget', { client_id: 'other' })).rejects.toThrow('לקוח לא נמצא');
  });
  it('returns client-written names as short single-line text', () => {
    const name = 'א\n\nב'.padEnd(500, 'ג');
    const report = budgetReport({ budgets: { [name]: 1 }, transactions: [] }, '2026-03');
    expect(report.categories[0].category).toHaveLength(60);
    expect(report.categories[0].category).not.toContain('\n');
  });
  it('lists who is over budget', async () => {
    const out = await callTool(db, 'a', 'over_budget', { month: '2026-03' });
    expect(out.clients.map(c => c.client)).toEqual(['לקוח']);
  });
});
