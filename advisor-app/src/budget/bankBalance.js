import { mk, addMonths } from './monthUtils.js';
import { planView } from './planHistory.js';
import { monthFigures } from './yearSummary.js';

export function monthActual(data, year, month, mode, today = new Date()) {
  const rows = new Map((planView(data, year, month, today).fixed_expenses || []).map(row => [row.id, row]));
  const transactions = (data.transactions || []).filter(t => t.type === 'income' || !rows.get(t.cat)?.fromSalary);
  return monthFigures({ ...data, transactions }, year, month, mode, today).actual;
}

function monthNet(data, year, month, mode, today) {
  const actual = monthActual(data, year, month, mode, today);
  return actual.income - actual.fixed - actual.variable;
}

export function bankProgress(data, mode, today = new Date()) {
  const start = data?.bank_start;
  const current = mk(today.getFullYear(), today.getMonth());
  if (!start?.month || !Number.isFinite(Number(start.amount)) || start.month > current) return null;
  let [year, month] = start.month.split('-').map(Number);
  month -= 1;
  let balance = Number(start.amount);
  const points = [{ key: start.month, year, month, balance }];
  while (mk(year, month) < current) {
    balance += monthNet(data, year, month, mode, today);
    ({ year, month } = addMonths(year, month, 1));
    points.push({ key: mk(year, month), year, month, balance });
  }
  const months = points.length - 1;
  const change = balance - Number(start.amount);
  return {
    balance,
    change,
    months,
    pace: months ? change / months : null,
    thisMonth: monthNet(data, today.getFullYear(), today.getMonth(), mode, today),
    points
  };
}
