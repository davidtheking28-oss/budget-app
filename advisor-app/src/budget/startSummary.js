import { computeCashflowSummary } from '../mapping/mappingMath.js';
import { getMonthTx, addMonths, mk, MONTH_NAMES } from './monthUtils.js';
import { monthActual, bankProgress } from './bankBalance.js';
import { netWorthFigures } from './netWorth.js';
import { incomeSourcesFor } from './budgetMath.js';

export const SUMMARY_ROWS = [
  { key: 'income', label: 'הכנסות בחודש', better: 1 },
  { key: 'expenses', label: 'הוצאות בחודש (בלי חיסכון)', better: -1 },
  { key: 'savings', label: 'חיסכון בחודש', better: 1 },
  { key: 'loans', label: 'החזר הלוואות בחודש', better: -1 },
  { key: 'bank', label: 'יתרה בעו"ש', better: 1 },
  { key: 'netWorth', label: 'שווי נקי', better: 1 }
];

export function relevantRows(start, now) {
  return SUMMARY_ROWS.filter(({ key }) => [start?.[key], now[key]].some(value => value !== null && value !== undefined && (value !== 0 || (key !== 'loans' && key !== 'savings'))));
}

function mappingFigures(source) {
  if (!source) return null;
  const transactions = source.transactions || [];
  const used = new Set(transactions.filter(t => !t.excluded).map(t => t.category));
  const auto = source.skip_auto ? [] : Object.entries(source.auto_frozen?.amounts || {})
    .filter(([category, amount]) => amount > 0 && !used.has(category))
    .map(([category, amount]) => ({ type: 'expense', category, amount, manual: true, source_month: 'manual' }));
  const all = [...transactions, ...auto];
  if (!all.length) return null;
  const flow = computeCashflowSummary(all);
  return { income: flow.hasIncomeData ? Math.round(flow.income) : null, expenses: Math.round(flow.expense - flow.savings), savings: Math.round(flow.savings) };
}

function recentMonths(data, mode, today) {
  const months = [];
  let at = { year: today.getFullYear(), month: today.getMonth() };
  for (let i = 0; i < 12 && months.length < 3; i++) {
    at = addMonths(at.year, at.month, -1);
    if (getMonthTx(data.transactions || [], at.year, at.month).some(t => t.type === 'expense')) months.push({ ...at, ...monthActual(data, at.year, at.month, mode, today) });
  }
  return months;
}

function balances(data, mode, today) {
  const { loans, totalAssets, totalLiabilities, netWorth } = netWorthFigures(data);
  const progress = bankProgress(data, mode, today);
  return {
    loans: Math.round(loans.reduce((total, loan) => total + (parseFloat(loan.monthly) || 0), 0)),
    bank: progress ? Math.round(progress.balance) : null,
    netWorth: totalAssets || totalLiabilities ? Math.round(netWorth) : null
  };
}

export function summaryNow(data, mapping, mode, today = new Date()) {
  const months = recentMonths(data, mode, today);
  if (months.length) {
    const average = value => Math.round(months.reduce((total, m) => total + value(m), 0) / months.length);
    const names = months.map(m => `${MONTH_NAMES[m.month]} ${m.year}`).reverse().join(', ');
    const recorded = average(m => m.income);
    const declared = recorded ? 0 : average(m => incomeSourcesFor(data.settings, m.year, m.month).reduce((total, s) => total + (parseFloat(s.amount) || 0), 0));
    const source = months.length === 1 ? `לפי מה שנרשם בתקציב ב${names}` : `ממוצע של מה שנרשם בתקציב: ${names}`;
    return {
      values: { income: recorded || declared || null, expenses: average(m => m.fixed + m.variable - m.savings), savings: average(m => m.savings), ...balances(data, mode, today) },
      source: declared ? `${source}. לא נרשמו הכנסות, ולכן ההכנסה היא לפי מקורות ההכנסה שהוגדרו בתקציב` : source
    };
  }
  const flow = mappingFigures(mapping);
  return {
    values: { income: null, expenses: null, savings: null, ...flow, ...balances(data, mode, today) },
    source: flow ? 'לפי המיפוי הנוכחי, כי עוד אין חודש שהסתיים עם הוצאות בתקציב' : 'עוד אין הוצאות לחודש שהסתיים, וגם אין מיפוי'
  };
}

export function summaryStart(data, mapping, mode, today = new Date()) {
  const first = mapping?.snapshots?.[0];
  const flow = mappingFigures(first ? { ...mapping, ...first, auto_frozen: null } : mapping);
  const now = balances(data, mode, today);
  const bank = data.bank_start && data.bank_start.month <= mk(today.getFullYear(), today.getMonth()) ? Number(data.bank_start.amount) : null;
  return { income: null, expenses: null, savings: null, ...flow, loans: now.loans, bank, netWorth: now.netWorth };
}
