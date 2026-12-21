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

const SALARY_EXPENSE = 'משכורת לחשבון הבית';
const SALARY_INCOME = 'משכורת מהעסק';

const sameAmount = (a, b) => a > 0 && Math.abs(a - b) <= 1;

export function combinedFigures(personal, business, year, month, today = new Date()) {
  return joinMonth(personal, monthFigures(personal, year, month, 'personal', today), monthFigures(business, year, month, 'business', today), year, month, today);
}

function yearSide(data, year, month, mode, months, today) {
  const empty = () => ({ income: 0, fixed: 0, variable: 0, savings: 0, categories: {} });
  if (!months.includes(month)) return { plan: empty(), actual: empty() };
  const figures = monthFigures(data, year, month, mode, today);
  const planStart = (data?.transactions || []).filter(t => t.fx && t.date).map(t => t.date.slice(0, 7)).sort()[0] || '0000-00';
  return monthKeyOf(year, month) < planStart ? { ...figures, plan: empty() } : figures;
}

const addDeep = (a, b) => (typeof b === 'number' ? (a || 0) + b : Object.fromEntries(Object.keys(b).map(key => [key, addDeep(a?.[key], b[key])])));

export function combinedYearFigures(personal, business, year, today = new Date()) {
  const homeMonths = yearMonths(personal?.transactions, year, today);
  const workMonths = yearMonths(business?.transactions, year, today);
  return [...new Set([...homeMonths, ...workMonths])].reduce((total, month) => {
    const { unmarked, ...figures } = joinMonth(personal, yearSide(personal, year, month, 'personal', homeMonths, today), yearSide(business, year, month, 'business', workMonths, today), year, month, today);
    return { ...addDeep(total, figures), unmarked: !!total?.unmarked || unmarked };
  }, null);
}

function joinMonth(personal, home, work, year, month, today) {
  const column = f => ({ income: f.income, expenses: f.fixed + f.variable - f.savings, savings: f.savings, balance: f.income - f.fixed - f.variable });
  const salaryOf = side => work[side].categories[SALARY_EXPENSE] || 0;
  const paysSalary = salaryOf('plan') > 0 || salaryOf('actual') > 0;
  const passed = side => (paysSalary ? salaryOf(side) : Math.max(0, column(work[side]).balance));
  const current = monthKeyOf(today.getFullYear(), today.getMonth());
  const tagged = new Set(incomeSourcesFor(personal?.settings, today.getFullYear(), today.getMonth()).filter(s => s.ofBusiness).map(s => s.name));
  const past = monthKeyOf(year, month) < current;
  const sources = incomeSourcesFor(personal?.settings, year, month)
    .map(s => ({ ...s, amount: parseFloat(s.amount) || 0, ofBusiness: s.ofBusiness || (past && tagged.has(s.name)) }));
  const marked = sources.some(s => s.ofBusiness);
  const fromWork = sources.filter(s => s.fromBusiness || (marked ? s.ofBusiness : /עסק/.test(s.name || '') || sameAmount(s.amount, passed('plan'))));
  const names = new Set([SALARY_INCOME, ...fromWork.map(s => s.name)]);
  const received = sum(getMonthTx(personal?.transactions, year, month).filter(t => t.type === 'income' && names.has(t.desc)).map(t => t.amount));
  const recorded = { plan: sources.length ? sum(fromWork.map(s => s.amount)) : received, actual: received };
  const figures = Object.fromEntries(['plan', 'actual'].map(side => {
    const own = column(home[side]);
    const firm = column(work[side]);
    const known = sameAmount(own.income, passed(side)) ? own.income : Math.min(own.income, recorded[side]);
    const transfer = known || (side === 'actual' && !paysSalary && marked ? 0 : passed(side));
    const otherIncome = own.income - known;
    const income = otherIncome + transfer;
    const both = { income: otherIncome + firm.income, expenses: own.expenses + firm.expenses - salaryOf(side), savings: own.savings + firm.savings };
    return [side, {
      personal: { ...own, income, balance: income - own.expenses - own.savings },
      business: firm,
      both: { ...both, balance: both.income - both.expenses - both.savings },
      transfer
    }];
  }));
  const { plan } = figures;
  return { ...figures, unmarked: !fromWork.length && plan.personal.income - plan.transfer > 0 && plan.transfer > 0 };
}

export function combinedRows(figures) {
  const row = (key, label, value, optional) => ({ key, label, optional, plan: value(figures.plan), actual: value(figures.actual) });
  return [
    row('workIncome', 'הכנסות העסק', f => f.business.income),
    row('workExpenses', 'הוצאות העסק', f => f.personal.expenses - f.both.expenses),
    row('workSavings', 'חיסכון והשקעות בעסק', f => -f.business.savings, true),
    row('transfer', 'עובר מהעסק לבית', f => f.transfer),
    row('otherIncome', 'הכנסות נוספות בבית', f => f.personal.income - f.transfer, true),
    row('homeExpenses', 'הוצאות הבית', f => -f.personal.expenses),
    row('homeSavings', 'חיסכון והשקעות בבית', f => -f.personal.savings, true),
    row('workLeft', 'נשאר בעסק', f => f.both.balance - f.personal.balance, true),
    row('balance', 'נשאר בסוף', f => f.both.balance)
  ].filter(r => !r.optional || Math.round(r.plan) !== 0 || Math.round(r.actual) !== 0);
}
