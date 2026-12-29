import { looksLikeCardCharge } from './mappingMath.js';

const cents = n => Math.round(Number(n) * 100);
const signed = t => (t.type === 'income' ? 1 : -1) * cents(t.amount);
const hasBalance = t => typeof t.balance === 'number' && Number.isFinite(t.balance);

export function fixDirections(rows) {
  const steps = newestFirst => rows.map((t, i) => {
    const older = rows[newestFirst ? i + 1 : i - 1];
    if (!older || !hasBalance(t) || !hasBalance(older)) return null;
    const delta = cents(t.balance) - cents(older.balance);
    return Math.abs(delta) === cents(t.amount) && delta !== 0 ? delta : null;
  });
  const score = list => list.reduce((n, delta, i) => n + (delta === null ? 0 : delta === signed(rows[i]) ? 2 : 1), 0);
  const down = steps(true);
  const up = steps(false);
  if (score(down) === score(up)) return rows;
  const best = score(down) > score(up) ? down : up;
  return rows.map((t, i) => {
    if (best[i] === null || best[i] === signed(t)) return t;
    return { ...t, type: best[i] > 0 ? 'income' : 'expense', category: null };
  });
}

function spreadDayBalances(rows) {
  const left = new Map();
  for (const t of rows) if (typeof t.day_balance === 'number') left.set(t.date, cents(t.day_balance));
  return rows.map(t => {
    if (hasBalance(t) || !left.has(t.date)) return t;
    const balance = left.get(t.date);
    left.set(t.date, balance - signed(t));
    return { ...t, balance: balance / 100 };
  });
}

export function checkStatements(transactions) {
  const rows = spreadDayBalances(transactions.filter(t => !t.manual && t.doc === 'bank' && t.date)).filter(hasBalance);
  const byBefore = new Map();
  for (const t of rows) {
    const before = cents(t.balance) - signed(t);
    byBefore.set(before, [...(byBefore.get(before) || []), t]);
  }
  const next = new Map();
  const linked = new Set();
  for (const t of rows) {
    const after = (byBefore.get(cents(t.balance)) || [])
      .filter(n => n !== t && !linked.has(n) && n.date >= t.date)
      .sort((a, b) => a.date.localeCompare(b.date))[0];
    if (after) { next.set(t, after); linked.add(after); }
  }
  const runs = rows.filter(t => !linked.has(t)).map(first => {
    let last = first;
    while (next.has(last)) last = next.get(last);
    return { from: first.date, to: last.date, before: cents(first.balance) - signed(first), after: cents(last.balance) };
  }).sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
  const gaps = runs.slice(1).map((run, i) => ({ from: runs[i].to, to: run.from, net: (run.before - runs[i].after) / 100 }));
  const dates = rows.map(t => t.date).sort();
  return { count: rows.length, from: dates[0] || null, to: dates.at(-1) || null, gaps };
}

export function cardChargesWithoutDetail(transactions) {
  const rows = transactions.filter(t => !t.manual && !t.excluded && t.doc === 'bank' && looksLikeCardCharge(t));
  return { count: rows.length, total: rows.reduce((sum, t) => sum + (Number(t.amount) || 0), 0) };
}
