import { fixedCatsFor, expenseCatsFor } from '../categories.js';
import { getMonthTx } from './monthUtils.js';
import { planView } from './planHistory.js';
import { monthKeyOf, incomeSourcesFor, budgetActuals } from './budgetMath.js';

const SAVINGS_CATEGORY = 'הוראת קבע לחסכון';
const sum = values => values.reduce((total, value) => total + (parseFloat(value) || 0), 0);
const sumRounded = values => values.reduce((total, value) => total + Math.round(parseFloat(value) || 0), 0);
const addInto = (target, source) => Object.entries(source).forEach(([label, value]) => { target[label] = (target[label] || 0) + value; });

export function monthFigures(data, year, month, mode, today = new Date()) {
  const view = planView(data, year, month, today);
  const rows = Object.fromEntries((view.fixed_expenses || []).map(row => [row.id, row]));
  const fixedNames = fixedCatsFor(view).filter(name => !rows[name]?.fromSalary);
  const isSavings = name => name === 'ליווי פיננסי' ? false : rows[name]?.savings || name === SAVINGS_CATEGORY;
  const fixed = Object.fromEntries(fixedNames.map(name => [name, parseFloat(rows[name]?.amount) || 0]));
  const variable = Object.fromEntries(expenseCatsFor(mode, view).map(name => [name, parseFloat(view.budgets?.[name]) || 0]));
  const actual = budgetActuals(view, getMonthTx(view.transactions, year, month));
  return {
    plan: {
      income: sum(incomeSourcesFor(data?.settings, year, month).map(source => source.amount)) || actual.income,
      fixed: sumRounded(Object.values(fixed)),
      variable: sumRounded(Object.values(variable)),
      savings: sum(fixedNames.filter(isSavings).map(name => fixed[name])),
      categories: { ...Object.fromEntries(Object.entries(fixed).filter(([name]) => !isSavings(name))), ...variable }
    },
    actual: {
      income: actual.income,
      fixed: sumRounded(Object.values(actual.fixed)) + actual.markShift,
      variable: sumRounded(Object.values(actual.variable)) - actual.markShift,
      savings: actual.savings,
      categories: { ...actual.fixed, ...actual.variable }
    }
  };
}

export function yearMonths(transactions, year, today = new Date()) {
  const last = year === today.getFullYear() ? today.getMonth() : 11;
  const first = (transactions || []).reduce((earliest, t) => t.date && t.date < earliest ? t.date : earliest, '9999');
  const from = first.startsWith(String(year)) ? Number(first.slice(5, 7)) - 1 : first < String(year) ? 0 : last;
  return Array.from({ length: Math.max(0, last - from + 1) }, (_, i) => from + i);
}

export function yearFigures(data, year, mode, current, today = new Date()) {
  const empty = () => ({ income: 0, fixed: 0, variable: 0, savings: 0, categories: {} });
  const total = { plan: empty(), actual: empty() };
  const planStart = (data?.transactions || []).filter(t => t.fx && t.date).map(t => t.date.slice(0, 7)).sort()[0] || '0000-00';
  yearMonths(data?.transactions, year, today).forEach(month => {
    const figures = current && monthKeyOf(year, month) === current.key ? current : monthFigures(data, year, month, mode, today);
    for (const side of ['plan', 'actual']) {
      if (side === 'plan' && monthKeyOf(year, month) < planStart) continue;
      for (const field of ['income', 'fixed', 'variable', 'savings']) total[side][field] += figures[side][field];
      addInto(total[side].categories, figures[side].categories);
    }
  });
  return total;
}
