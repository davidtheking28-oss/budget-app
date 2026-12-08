import { describe, it, expect } from 'vitest';
import { recordPlan, planView, rollPlan, editPlanMonth, liveAmounts, withPlan, monthEdits, editPlanMonths, renamePlanHistory, earlierMonthChanges, valueAt as valueAtMonth, schedulePayments } from './planHistory.js';

const today = new Date(2026, 10, 29);
const data = (extra = {}) => ({ budgets: { food: 2000 }, fixed_expenses: [{ id: 'rent', amount: 3000 }], settings: {}, ...extra });
const history = (before, after) => recordPlan(recordPlan(undefined, liveAmounts(before), '2026-11'), liveAmounts(after), '2026-12');

describe('recordPlan', () => {
  it('freezes earlier months when a later month changes', () => {
    const after = data({ budgets: { food: 1500 }, settings: { planHistory: history(data(), data({ budgets: { food: 1500 } })) } });
    expect(planView(after, 2026, 10, new Date(2026, 11, 1)).budgets.food).toBe(2000);
    expect(planView(after, 2026, 11, new Date(2026, 11, 1)).budgets.food).toBe(1500);
  });
  it('keeps a deleted row in earlier months and hides it later', () => {
    const next = data({ fixed_expenses: [] });
    const after = { ...next, settings: { planHistory: history(data(), next) } };
    expect(planView(after, 2026, 10, new Date(2026, 11, 1)).fixed_expenses).toEqual([{ id: 'rent', amount: 3000 }]);
    expect(planView(after, 2026, 11, new Date(2026, 11, 1)).fixed_expenses).toEqual([]);
  });
  it('does not show a new category in earlier months', () => {
    const next = data({ budgets: { food: 2000, pets: 100 } });
    const after = { ...next, settings: { planHistory: history(data(), next) } };
    expect(planView(after, 2026, 10, new Date(2026, 11, 1)).budgets.pets).toBeUndefined();
  });
});

describe('editPlanMonth', () => {
  it('applies a future edit from that month onward only', () => {
    const planHistory = editPlanMonth(undefined, data(), 'budgets', 'food', '2026-12', 1500, today);
    const next = data({ settings: { planHistory } });
    expect(planView(next, 2026, 10, today).budgets.food).toBe(2000);
    expect(planView(next, 2026, 11, today).budgets.food).toBe(1500);
    expect(planView(next, 2027, 0, today).budgets.food).toBe(1500);
  });
  it('corrects a past month without touching the months after it', () => {
    const planHistory = editPlanMonth(undefined, data(), 'budgets', 'food', '2026-09', 900, today);
    const next = data({ settings: { planHistory } });
    expect(planView(next, 2026, 8, today).budgets.food).toBe(900);
    expect(planView(next, 2026, 9, today).budgets.food).toBe(2000);
    expect(planView(next, 2026, 7, today).budgets.food).toBe(2000);
  });
});

describe('rollPlan', () => {
  it('moves a due future amount into the live budget once', () => {
    const planHistory = editPlanMonth(undefined, data(), 'budgets', 'food', '2026-12', 1500, today);
    const start = data({ settings: { planHistory, planApplied: '2026-11' } });
    expect(rollPlan(start, today)).toBe(null);
    const patch = rollPlan(start, new Date(2026, 11, 1));
    expect(patch.budgets.food).toBe(1500);
    expect(patch.settings.planApplied).toBe('2026-12');
    expect(rollPlan({ ...start, ...patch }, new Date(2026, 11, 2))).toBe(null);
  });
});

describe('withPlan', () => {
  it('seeds the old values before the first change and records the new ones', () => {
    const patch = withPlan(data(), { budgets: { food: 1500 } }, new Date(2026, 11, 5));
    expect(patch.settings.planHistory.budgets.food).toEqual({ '0000-00': 2000, '2026-12': 1500 });
    expect(patch.settings.planApplied).toBe('2026-12');
  });
  it('leaves settings alone for a save that cannot change the plan', () => {
    expect(withPlan(data(), { goals: [] }, today)).toEqual({ goals: [] });
  });
});

describe('rollPlan after a skipped month', () => {
  it('keeps the loan payment of a month nobody opened', () => {
    const name = 'החזר הלוואות + חיוב קבוע';
    const start = {
      budgets: { [name]: 2000 }, fixed_expenses: [{ id: name, amount: 2000, linkedSource: 'loans' }],
      loans: [{ id: 'l', monthly: 2000, remaining: 9000, asOf: '2026-11-10', schedule: { '2026-12': 1500, '2027-01': 1000 } }],
      settings: { planApplied: '2026-11', planHistory: { fixed: { [name]: { '0000-00': 2000 } }, budgets: { [name]: { '0000-00': 2000 } } } }
    };
    const patch = rollPlan(start, new Date(2027, 0, 3));
    expect(patch.settings.planHistory.fixed[name]['2026-12']).toBe(1500);
    expect(patch.settings.planHistory.budgets[name]['2026-12']).toBe(1500);
  });
});

describe('month edits from the wizard', () => {
  it('collects changed, added and removed rows only', () => {
    const opened = new Map([['food', '2000'], ['fuel', '300'], ['gym', '90']]);
    const rows = [{ name: 'food', amount: '1500' }, { name: 'fuel', amount: '300' }, { name: 'pets', amount: '50' }];
    expect(monthEdits(rows, opened, 'budgets')).toEqual([
      { kind: 'budgets', cat: 'food', value: 1500 }, { kind: 'budgets', cat: 'pets', value: 50 }, { kind: 'budgets', cat: 'gym', value: 0 }
    ]);
  });
  it('writes a fixed row to both the plan and the budget of that month onward', () => {
    const settings = editPlanMonths(data(), [{ kind: 'fixed', cat: 'rent', value: 3200 }], '2026-12', today);
    const next = data({ settings });
    expect(planView(next, 2026, 10, today).fixed_expenses[0].amount).toBe(3000);
    expect(planView(next, 2026, 11, today).fixed_expenses[0].amount).toBe(3200);
    expect(planView(next, 2026, 11, today).budgets.rent).toBe(3200);
  });
});

describe('renamePlanHistory', () => {
  it('moves the earlier months of a renamed category to its new name', () => {
    const renamed = renamePlanHistory({ fixed: { rent: { '0000-00': 3000 } }, budgets: { food: { '0000-00': 2000 } } }, { food: 'groceries' });
    expect(renamed).toEqual({ fixed: { rent: { '0000-00': 3000 } }, budgets: { groceries: { '0000-00': 2000 } } });
  });
});

describe('a loans row with nothing to pay in a month', () => {
  const name = 'החזר הלוואות + חיוב קבוע';
  const start = { budgets: { [name]: 500 }, fixed_expenses: [{ id: name, amount: 500, linkedSource: 'loans' }], loans: [{ id: 'l', monthly: 500, schedule: { '2026-12': 0 } }], settings: {} };
  it('stays visible at zero while the loan is active', () => {
    expect(planView(start, 2026, 11, today).fixed_expenses).toEqual([{ id: name, amount: 0, linkedSource: 'loans' }]);
  });
});

describe('guards against late and early writers', () => {
  it('keeps an edit made before the month rolled over the planned amount', () => {
    const start = data({ budgets: { food: 1800 }, settings: { planApplied: '2026-11', planHistory: { fixed: {}, budgets: { food: { '0000-00': 2000, '2026-12': 1200 } } } } });
    expect(rollPlan(start, new Date(2026, 11, 1)).budgets.food).toBe(1800);
  });
  it('leaves the history alone when the clock is behind it', () => {
    const planHistory = { fixed: {}, budgets: { food: { '0000-00': 1000, '2026-12': 1200 } } };
    const patch = withPlan(data({ settings: { planApplied: '2026-12', planHistory } }), { budgets: { food: 1200 } }, today);
    expect(patch.settings).toBeUndefined();
  });
});

describe('planView loans', () => {
  const loans = [{ id: 'l', monthly: 2000, remaining: 4000, asOf: '2026-11-10', schedule: { '2026-12': 1500 } }];
  const name = 'החזר הלוואות + חיוב קבוע';
  const start = { budgets: { [name]: 2000 }, fixed_expenses: [{ id: name, amount: 2000, linkedSource: 'loans' }], loans, settings: {} };
  const amount = (y, m) => planView(start, y, m, today).fixed_expenses.find(row => row.id === name)?.amount;
  it('projects each future month from the loan schedule and balance', () => {
    expect(amount(2026, 10)).toBe(2000);
    expect(amount(2026, 11)).toBe(1500);
    expect(amount(2027, 1)).toBe(1000);
    expect(amount(2027, 2)).toBeUndefined();
  });
});

describe('month plans: every edited month keeps what was saved in it', () => {
  const base = () => data({ budgets: { food: 2000, fuel: 300, rent: 3000 } });
  const buildDecember = () => {
    const settings = editPlanMonths(base(), [{ kind: 'budgets', cat: 'food', value: 1500 }, { kind: 'budgets', cat: 'fuel', value: 300 }, { kind: 'fixed', cat: 'rent', value: 3200 }], '2026-12', today);
    return base() && { ...base(), settings };
  };
  it('a budget built for December leaves November as it was', () => {
    const next = buildDecember();
    expect(planView(next, 2026, 10, today).budgets).toEqual({ food: 2000, fuel: 300, rent: 3000 });
    expect(planView(next, 2026, 11, today).budgets).toEqual({ food: 1500, fuel: 300, rent: 3200 });
  });
  it('a later change to the current month does not reach the built December variable budget', () => {
    const next = buildDecember();
    const patch = withPlan(next, { budgets: { food: 2000, fuel: 500, rent: 3000 } }, today);
    const after = { ...next, ...patch };
    expect(planView(after, 2026, 10, today).budgets.fuel).toBe(500);
    expect(planView(after, 2026, 11, today).budgets.fuel).toBe(300);
    expect(planView(after, 2027, 0, today).budgets.fuel).toBe(300);
  });
  it('a month nobody built starts like the month before it', () => {
    const patch = withPlan(base(), { budgets: { food: 1800, fuel: 300, rent: 3000 } }, today);
    const after = { ...base(), ...patch };
    expect(planView(after, 2026, 11, today).budgets.food).toBe(1800);
    expect(planView(after, 2027, 2, today).budgets.food).toBe(1800);
  });
  it('a fixed expense changed in the current month leaves a built month as saved and reaches months not built', () => {
    const next = buildDecember();
    const rent = (state, y, m) => planView(state, y, m, today).fixed_expenses.find(r => r.id === 'rent').amount;
    const after = { ...next, ...withPlan(next, { budgets: { ...next.budgets, rent: 3500 }, fixed_expenses: [{ id: 'rent', amount: 3500 }] }, today) };
    expect(rent(after, 2026, 10)).toBe(3500);
    expect(rent(after, 2026, 11)).toBe(3200);
    expect(rent(after, 2027, 3)).toBe(3200);
    expect(planView(after, 2026, 11, today).budgets.food).toBe(1500);
    const open = { ...base(), ...withPlan(base(), { budgets: { ...base().budgets, rent: 3500 }, fixed_expenses: [{ id: 'rent', amount: 3500 }] }, today) };
    expect(rent(open, 2026, 11)).toBe(3500);
  });
  it('each edited month keeps its own fixed expense, later edits elsewhere do not reach it', () => {
    const next = buildDecember();
    const rent = (state, y, m) => planView(state, y, m, today).fixed_expenses.find(r => r.id === 'rent').amount;
    const later = { ...next, settings: { ...next.settings, ...editPlanMonths(next, [{ kind: 'fixed', cat: 'rent', value: 3400 }], '2027-02', today) } };
    expect(rent(later, 2026, 11)).toBe(3200);
    expect(rent(later, 2027, 1)).toBe(3400);
    expect(rent(later, 2027, 5)).toBe(3400);
    const again = { ...later, settings: { ...later.settings, ...editPlanMonths(later, [{ kind: 'fixed', cat: 'rent', value: 3250 }], '2026-12', today) } };
    expect(rent(again, 2026, 11)).toBe(3250);
    expect(rent(again, 2027, 0)).toBe(3250);
    expect(rent(again, 2027, 1)).toBe(3400);
    expect(rent(again, 2026, 10)).toBe(3000);
  });
  it('a past month correction changes only that month', () => {
    const settings = editPlanMonths(base(), [{ kind: 'fixed', cat: 'rent', value: 2800 }, { kind: 'budgets', cat: 'food', value: 900 }], '2026-09', today);
    const next = { ...base(), settings };
    expect(planView(next, 2026, 8, today).budgets.food).toBe(900);
    expect(planView(next, 2026, 8, today).fixed_expenses.find(r => r.id === 'rent').amount).toBe(2800);
    expect(planView(next, 2026, 9, today).budgets.food).toBe(2000);
    expect(planView(next, 2026, 9, today).fixed_expenses.find(r => r.id === 'rent').amount).toBe(3000);
  });
  it('the built December becomes the live budget when December starts', () => {
    const next = { ...buildDecember(), settings: { ...buildDecember().settings, planApplied: '2026-11' } };
    const patch = rollPlan(next, new Date(2026, 11, 1));
    expect(patch.budgets).toMatchObject({ food: 1500, fuel: 300, rent: 3200 });
  });
});

describe('save guard: earlier months never change', () => {
  const nov = new Date(2026, 10, 29);
  const plain = { budgets: { food: 2000, rent: 3000 }, fixed_expenses: [{ id: 'rent', amount: 3000 }], settings: {} };
  const tracked = { ...plain, settings: { planHistory: recordPlan(undefined, liveAmounts(plain), '2026-11'), planApplied: '2026-11' } };
  const after = (base, patch) => ({ ...base, ...withPlan(base, patch, nov) });
  const live = (base, budgets, fixed) => ({ budgets: { ...base.budgets, ...budgets }, ...(fixed ? { fixed_expenses: fixed } : {}) });

  it('lets a current month edit through, with or without history', () => {
    for (const base of [plain, tracked]) {
      expect(earlierMonthChanges(base, after(base, live(base, { food: 1500 })), '2026-11', [], nov)).toEqual([]);
      expect(earlierMonthChanges(base, after(base, live(base, { rent: 3300 }, [{ id: 'rent', amount: 3300 }])), '2026-11', [], nov)).toEqual([]);
      expect(earlierMonthChanges(base, after(base, live(base, { gym: 150 })), '2026-11', [], nov)).toEqual([]);
      const { food: _food, ...rest } = base.budgets;
      expect(earlierMonthChanges(base, after(base, { budgets: rest }), '2026-11', [], nov)).toEqual([]);
    }
  });

  it('lets building a future month and fixing a past month through', () => {
    const future = { settings: { ...tracked.settings, ...editPlanMonths(tracked, [{ kind: 'budgets', cat: 'food', value: 1500 }, { kind: 'fixed', cat: 'rent', value: 3200 }], '2026-12', nov) } };
    expect(earlierMonthChanges(tracked, after(tracked, future), '2026-12', [], nov)).toEqual([]);
    const past = { settings: { ...tracked.settings, ...editPlanMonths(tracked, [{ kind: 'budgets', cat: 'food', value: 1700 }], '2026-09', nov) } };
    expect(earlierMonthChanges(tracked, after(tracked, past), '2026-09', [], nov)).toEqual([]);
  });

  it('stops a December save that would rewrite November', () => {
    const stray = earlierMonthChanges(tracked, after(tracked, live(tracked, { food: 1500 })), '2026-12', [], nov);
    expect(stray[0]).toEqual({ month: '2026-11', cat: 'food', from: 2000, to: 1500 });
  });

  it('skips linked rows and renamed categories', () => {
    const linked = { ...tracked, fixed_expenses: [...tracked.fixed_expenses, { id: 'loans', amount: 900, linkedSource: 'loans' }], budgets: { ...tracked.budgets, loans: 900 } };
    expect(earlierMonthChanges(linked, { ...linked, budgets: { ...linked.budgets, loans: 950 } }, '2026-12', [], nov)).toEqual([]);
    expect(earlierMonthChanges(tracked, after(tracked, live(tracked, { food: 1500 })), '2026-12', ['food'], nov)).toEqual([]);
  });
});

describe('audit fixes', () => {
  const nov = new Date(2026, 10, 29);
  const base = () => data({ budgets: { food: 2000, fuel: 300, rent: 3000 } });
  const built = () => ({ ...base(), settings: editPlanMonths(base(), [{ kind: 'budgets', cat: 'food', value: 1500 }, { kind: 'budgets', cat: 'fuel', value: 300 }], '2026-12', nov) });

  it('a category added this month stays out of a month already built, and reaches months not built', () => {
    const next = built();
    const after = { ...next, ...withPlan(next, { budgets: { ...next.budgets, pets: 100 }, fixed_expenses: [...next.fixed_expenses, { id: 'gym', amount: 150 }] }, nov) };
    expect(planView(after, 2026, 10, nov).budgets.pets).toBe(100);
    expect(planView(after, 2026, 11, nov).budgets.pets).toBeUndefined();
    expect(planView(after, 2026, 11, nov).fixed_expenses.some(r => r.id === 'gym')).toBe(false);
    const open = { ...base(), ...withPlan(base(), { budgets: { ...base().budgets, pets: 100 } }, nov) };
    expect(planView(open, 2026, 11, nov).budgets.pets).toBe(100);
  });

  it('renaming onto a name that only exists in history keeps both amounts in earlier months', () => {
    const history = { fixed: {}, budgets: { food: { '0000-00': 2000 }, groceries: { '0000-00': 500, '2026-10': 0 } } };
    const out = renamePlanHistory(history, { food: 'groceries' });
    expect(valueAtMonth(out.budgets.groceries, '2026-09')).toBe(2500);
    expect(valueAtMonth(out.budgets.groceries, '2026-11')).toBe(2000);
    expect(out.budgets.food).toBeUndefined();
  });

  it('a deleted salary-funded saving stays salary-funded in earlier months', () => {
    const history = { fixed: { fund: { '0000-00': 500, '2026-11': 0 } }, budgets: {}, savings: { fund: 'salary' } };
    const row = planView({ budgets: {}, fixed_expenses: [], settings: { planHistory: history, planApplied: '2026-11' } }, 2026, 9, nov).fixed_expenses.find(r => r.id === 'fund');
    expect(row).toMatchObject({ amount: 500, savings: true, fromSalary: true });
  });
});

describe('a fund moved to the salary', () => {
  const data = { fixed_expenses: [{ id: 'X', amount: 500, savings: true, fromSalary: true }], budgets: {}, settings: { planHistory: { fixed: { X: { '0000-00': 500 } }, budgets: {}, savings: { X: true } } } };
  it('stays an account saving in earlier months', () => {
    const history = recordPlan(data.settings.planHistory, liveAmounts(data), '2026-11');
    const view = planView({ ...data, settings: { planHistory: history } }, 2026, 9, new Date(2026, 10, 15));
    expect(view.fixed_expenses[0].fromSalary).toBe(false);
  });
});

describe('schedulePayments', () => {
  const start = data({ budgets: { coach: 800 }, fixed_expenses: [{ id: 'coach', amount: 800 }] });
  const planned = (total, from = start) => ({ ...from, ...schedulePayments(from, 'coach', total, '2026-10', today) });
  const amounts = (plan, month, now = today) => planView(plan, 2027, month, now).fixed_expenses.map(row => row.amount);
  it('drops the row after the last payment, also once that month arrives', () => {
    const plan = planned(4);
    expect(amounts(plan, 0)).toEqual([800]);
    expect(amounts(plan, 1)).toEqual([]);
    expect(rollPlan(plan, new Date(2027, 1, 1))).toMatchObject({ fixed_expenses: [], budgets: {} });
  });
  it('moves or removes the end when the number changes', () => {
    expect(amounts(planned(6, planned(4)), 1)).toEqual([800]);
    expect(amounts(planned(4, planned(6)), 1)).toEqual([]);
    expect(amounts(planned(0, planned(4)), 1)).toEqual([800]);
  });
});
