import { loanAt } from './loanMath.js';
import { mk, currentInstallments, isLoanEnded } from './monthUtils.js';

const START = '0000-00';

const round = value => Math.round(value * 100) / 100;

export function valueAt(series, key) {
  const keys = Object.keys(series || {}).filter(k => k <= key).sort();
  return keys.length ? Number(series[keys[keys.length - 1]]) || 0 : 0;
}

export function liveAmounts(data) {
  return {
    fixed: Object.fromEntries((data?.fixed_expenses || []).map(row => [row.id, Number(row.amount) || 0])),
    budgets: Object.fromEntries(Object.entries(data?.budgets || {}).map(([cat, amount]) => [cat, Number(amount) || 0])),
    savings: Object.fromEntries((data?.fixed_expenses || []).filter(row => row.savings).map(row => [row.id, row.fromSalary ? 'salary' : true]))
  };
}

export function recordPlan(history, live, key) {
  const out = {};
  const built = [...new Set(Object.values(history?.budgets || {}).flatMap(Object.keys))].filter(k => k > key);
  for (const kind of ['fixed', 'budgets']) {
    const series = { ...(history?.[kind] || {}) };
    for (const cat of new Set([...Object.keys(series), ...Object.keys(live[kind])])) {
      const value = live[kind][cat] || 0;
      if (!history) { series[cat] = { [START]: value }; continue; }
      const own = series[cat] || { [START]: 0, ...Object.fromEntries(built.map(k => [k, 0])) };
      series[cat] = valueAt(own, key) === value ? own : { ...own, [key]: value };
    }
    out[kind] = series;
  }
  const savings = { ...history?.savings, ...live.savings };
  if (Object.keys(savings).length) out.savings = savings;
  const salary = { ...history?.salary };
  for (const [cat, flag] of Object.entries(live.savings || {})) {
    const was = history?.savings?.[cat];
    const own = salary[cat] || (was === undefined ? null : { [START]: was === 'salary' });
    if (own && !!valueAt(own, key) !== (flag === 'salary')) salary[cat] = { ...own, [key]: flag === 'salary' };
  }
  if (Object.keys(salary).length) out.salary = salary;
  return out;
}

const nextKey = key => { const [y, m] = key.split('-').map(Number); return mk(m === 12 ? y + 1 : y, m === 12 ? 0 : m); };

export function editPlanMonth(history, data, kind, cat, month, value, today = new Date()) {
  const current = mk(today.getFullYear(), today.getMonth());
  const out = recordPlan(history, liveAmounts(data), current);
  const series = { ...(out[kind][cat] || { [START]: 0 }) };
  if (month < current) {
    const after = nextKey(month);
    if (!(after in series)) series[after] = valueAt(series, after);
  }
  series[month] = value;
  return { ...out, [kind]: { ...out[kind], [cat]: series } };
}

function applySeries(data, history, picker) {
  const pick = typeof picker === 'function' ? { fixed: picker, budgets: picker } : picker;
  const rows = new Map((data.fixed_expenses || []).map(row => [row.id, row]));
  const budgets = { ...(data.budgets || {}) };
  for (const [cat, series] of Object.entries(history?.fixed || {})) {
    const amount = pick.fixed(series, cat);
    if (amount === null) continue;
    const row = rows.get(cat);
    if (amount > 0 || row?.savings) rows.set(cat, { ...row, id: cat, amount, ...(history.savings?.[cat] ? { savings: true } : {}), ...(history.savings?.[cat] === 'salary' ? { fromSalary: true } : {}) });
    else rows.delete(cat);
  }
  for (const [cat, series] of Object.entries(history?.budgets || {})) {
    const amount = pick.budgets(series, cat);
    if (amount === null) continue;
    if (amount > 0) budgets[cat] = amount;
    else delete budgets[cat];
  }
  return { fixed_expenses: [...rows.values()], budgets };
}

const SOURCE_AMOUNT = {
  loans: (data, key) => (data.loans || []).filter(row => !row.closed && !row.hidden && !isLoanEnded(row, key))
    .reduce((sum, row) => sum + loanAt(row, key).monthly, 0),
  payments: (data, key) => (data.payments || []).filter(row => !row.closed && !row.hidden && Number(row.total) > 0 && currentInstallments(row, Number(row.total), key) < Number(row.total))
    .reduce((sum, row) => sum + (Number(row.amount) || 0), 0)
};

export function planView(data, year, month, today = new Date()) {
  if (!data) return data;
  const current = mk(today.getFullYear(), today.getMonth());
  const key = mk(year, month);
  if (key === current) { const rolled = rollPlan(data, today); return rolled ? { ...data, ...rolled } : data; }
  const history = data.settings?.planHistory;
  if (key < current) {
    if (!history) return data;
    const past = applySeries(data, history, series => valueAt(series, key));
    past.fixed_expenses = past.fixed_expenses.map(row => history.salary?.[row.id] ? { ...row, fromSalary: !!valueAt(history.salary[row.id], key) } : row);
    return { ...data, ...past };
  }
  const planned = applySeries(data, history, series => Object.keys(series).some(k => k > current && k <= key) ? valueAt(series, key) : null);
  const fixed = planned.fixed_expenses.flatMap(row => {
    if (!SOURCE_AMOUNT[row.linkedSource]) return [row];
    const amount = round(SOURCE_AMOUNT[row.linkedSource](data, key));
    if (amount > 0) { planned.budgets[row.id] = amount; return [{ ...row, amount }]; }
    delete planned.budgets[row.id];
    return row.linkedSource === 'loans' && (data.loans || []).some(loan => !loan.closed && !loan.hidden && !isLoanEnded(loan, key)) ? [{ ...row, amount: 0 }] : [];
  });
  return { ...data, fixed_expenses: fixed, budgets: planned.budgets };
}

export function earlierMonthChanges(before, after, key, ignore = [], today = new Date()) {
  const amounts = view => ({ ...view?.budgets, ...Object.fromEntries((view?.fixed_expenses || []).map(row => [row.id, row.amount])) });
  const linked = new Set([...(before.fixed_expenses || []), ...(after.fixed_expenses || [])].filter(row => row.linkedSource).map(row => row.id));
  const [year, month] = key.split('-').map(Number);
  const out = [];
  for (let back = 1; back <= 24; back++) {
    const index = year * 12 + month - 1 - back;
    const was = amounts(planView(before, Math.floor(index / 12), index % 12, today));
    const now = amounts(planView(after, Math.floor(index / 12), index % 12, today));
    for (const cat of new Set([...Object.keys(was), ...Object.keys(now)])) {
      if (!linked.has(cat) && !ignore.includes(cat) && (Number(was[cat]) || 0) !== (Number(now[cat]) || 0)) out.push({ month: mk(Math.floor(index / 12), index % 12), cat, from: Number(was[cat]) || 0, to: Number(now[cat]) || 0 });
    }
  }
  return out;
}

const addSeries = (a, b) => Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map(k => [k, valueAt(a, k) + valueAt(b, k)]));

export function renamePlanHistory(history, renames) {
  return Object.fromEntries(Object.entries(history).map(([kind, entries]) => {
    if (kind === 'savings') return [kind, Object.fromEntries(Object.entries(entries).map(([cat, flag]) => [Object.hasOwn(renames, cat) ? renames[cat] : cat, flag]))];
    if (kind === 'salary') return [kind, Object.fromEntries(Object.entries(entries).map(([cat, series]) => [Object.hasOwn(renames, cat) ? renames[cat] : cat, series]))];
    const out = {};
    for (const [cat, series] of Object.entries(entries)) {
      const name = Object.hasOwn(renames, cat) ? renames[cat] : cat;
      out[name] = out[name] ? addSeries(out[name], series) : series;
    }
    return [kind, out];
  }));
}

export function monthEdits(rows, opened, kind) {
  const names = new Set(rows.map(row => row.name.trim()));
  return [
    ...rows.filter(row => row.name.trim() && !row.linked && (opened.get(row.name) ?? '') !== String(row.amount ?? '')).map(row => ({ kind, cat: row.name.trim(), value: Number(row.amount) || 0 })),
    ...[...opened.keys()].filter(name => name.trim() && !names.has(name.trim())).map(cat => ({ kind, cat, value: 0 }))
  ];
}

export function editPlanMonths(data, edits, month, today = new Date()) {
  const current = mk(today.getFullYear(), today.getMonth());
  const history = edits.reduce((out, { kind, cat, value }) => {
    const base = { ...data, settings: { ...data.settings, planHistory: out } };
    const next = editPlanMonth(out, base, 'budgets', cat, month, value, today);
    return kind === 'fixed' ? editPlanMonth(next, base, 'fixed', cat, month, value, today) : next;
  }, data.settings?.planHistory);
  return history ? { planHistory: history, planApplied: current } : {};
}

export function rollPlan(data, today = new Date()) {
  const current = mk(today.getFullYear(), today.getMonth());
  const history = data?.settings?.planHistory;
  const applied = data?.settings?.planApplied || current;
  if (!history || applied >= current) return null;
  let planHistory = history;
  const live = liveAmounts(data);
  const planned = kind => (series, cat) => Object.keys(series).some(k => k > applied && k <= current) && (live[kind][cat] || 0) === valueAt(series, applied) ? valueAt(series, current) : null;
  for (let month = nextKey(applied); month < current; month = nextKey(month)) {
    for (const row of data.fixed_expenses || []) {
      if (!SOURCE_AMOUNT[row.linkedSource]) continue;
      const amount = round(SOURCE_AMOUNT[row.linkedSource](data, month));
      for (const kind of ['fixed', 'budgets']) {
        const series = planHistory[kind]?.[row.id] || { [START]: Number(row.amount) || 0 };
        if (valueAt(series, month) !== amount) planHistory = { ...planHistory, [kind]: { ...planHistory[kind], [row.id]: { ...series, [month]: amount } } };
      }
    }
  }
  return {
    ...applySeries(data, history, { fixed: planned('fixed'), budgets: planned('budgets') }),
    settings: { ...data.settings, planHistory, planApplied: current }
  };
}

export function paymentNumber(start, key) {
  const index = value => Number(value.slice(0, 4)) * 12 + Number(value.slice(5));
  return index(key) - index(start) + 1;
}

export function schedulePayments(data, cat, total, start, today = new Date()) {
  const current = mk(today.getFullYear(), today.getMonth());
  const rolled = rollPlan(data, today);
  const base = { ...data, ...rolled };
  const live = liveAmounts(base);
  const history = recordPlan(base.settings?.planHistory, live, current);
  let end = null;
  if (total) for (end = start; paymentNumber(start, end) <= total;) end = nextKey(end);
  const planHistory = { ...history };
  for (const kind of ['fixed', 'budgets']) {
    const series = { ...(history[kind][cat] || { [START]: 0 }) };
    for (const key of [...Object.keys(series), ...(end ? [end] : [])]) {
      if (key > current) series[key] = end && key >= end ? 0 : live[kind][cat] || 0;
    }
    planHistory[kind] = { ...history[kind], [cat]: series };
  }
  return { ...rolled, settings: { ...base.settings, planHistory, planApplied: current, paymentPlans: { ...base.settings?.paymentPlans, [cat]: total ? { total, start } : null } } };
}

export function withPlan(base, patch, today = new Date()) {
  const current = mk(today.getFullYear(), today.getMonth());
  const rolled = rollPlan(base, today);
  const start = { ...base, ...rolled };
  const full = { ...rolled, ...patch, ...(rolled && patch.settings ? { settings: { ...rolled.settings, ...patch.settings } } : {}) };
  if (!full.budgets && !full.fixed_expenses && !full.settings?.planHistory) return full;
  if (start.settings?.planApplied > current) return full;
  const settings = { ...start.settings, ...full.settings };
  const history = recordPlan(recordPlan(settings.planHistory, liveAmounts(start), current), liveAmounts({ ...start, ...full }), current);
  return { ...full, settings: { ...settings, planHistory: history, planApplied: current } };
}
