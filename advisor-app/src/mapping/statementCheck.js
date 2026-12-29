import { dropRepeatedAcrossFiles, excludeCardTotals, looksLikeCardCharge } from './mappingMath.js';
import { merchantNorm } from './merchants.js';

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

function fixUnlinkedDirections(rows, classify) {
  const bank = rows.filter(t => t.doc === 'bank' && t.date && hasBalance(t));
  const before = t => cents(t.balance) - signed(t);
  return rows.map(t => {
    if (!bank.includes(t) || t.picked) return t;
    const older = bank.filter(o => o !== t && o.date <= t.date);
    if (older.some(o => cents(o.balance) === before(t))) return t;
    const flipped = cents(t.balance) + signed(t);
    if (!older.some(o => cents(o.balance) === flipped && before(o) !== cents(t.balance))) return t;
    return classify({ ...t, type: t.type === 'income' ? 'expense' : 'income', category: null });
  });
}

export function combineStatements(kept, added, classify = t => t) {
  const before = kept.filter(t => !t.gap).map(t => (t.internal ? countInternal(t) : t)).map(t => {
    if (!t.excluded || t.picked || !looksLikeCardCharge(t)) return t;
    const plain = { ...t };
    delete plain.excluded;
    delete plain.inexact;
    return plain;
  });
  return excludeCardTotals(excludeInternalTransfers(fixUnlinkedDirections(dropRepeatedAcrossFiles([...before, ...added]), classify)));
}

function spreadDayBalances(rows) {
  const left = new Map();
  const ofDay = {};
  for (const t of rows) {
    if (typeof t.day_balance !== 'number') continue;
    left.set(t.date + '|' + t.day_balance, cents(t.day_balance));
    (ofDay[t.date] ||= new Set()).add(t.day_balance);
  }
  return rows.map(t => {
    if (hasBalance(t)) return t;
    const own = t.day_balance ?? (ofDay[t.date]?.size === 1 ? [...ofDay[t.date]][0] : null);
    const key = t.date + '|' + own;
    if (!left.has(key)) return t;
    const balance = left.get(key);
    left.set(key, balance - signed(t));
    return { ...t, balance: balance / 100 };
  });
}

const pageOf = t => `${t.file}|${t.page ?? ''}`;

function runsOf(rows) {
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
      .sort((a, b) => (pageOf(b) === pageOf(t)) - (pageOf(a) === pageOf(t)) || a.date.localeCompare(b.date))[0];
    if (after) { next.set(t, after); linked.add(after); }
  }
  return rows.filter(t => !linked.has(t)).map(first => {
    const own = [first];
    while (next.has(own.at(-1))) own.push(next.get(own.at(-1)));
    const last = own.at(-1);
    return { first, rows: own, from: first.date, to: last.date, before: cents(first.balance) - signed(first), after: cents(last.balance) };
  }).sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
}

function connectedRuns(runs) {
  const groups = [];
  for (const run of runs) {
    const pages = new Set(run.rows.map(pageOf));
    const touching = groups.filter(g => [...pages].some(p => g.pages.has(p)) || g.runs.some(r => r.after === run.before || r.before === run.after));
    const merged = { runs: [run, ...touching.flatMap(g => g.runs)], pages: new Set([...pages, ...touching.flatMap(g => [...g.pages])]) };
    groups.splice(0, groups.length, ...groups.filter(g => !touching.includes(g)), merged);
  }
  for (const g of groups) g.runs.sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
  return groups.sort((a, b) => a.runs[0].from.localeCompare(b.runs[0].from));
}

const rowsIn = g => g.runs.flatMap(r => r.rows);
const spans = (a, b) => rowsIn(b).length > 1 && a.runs.some(x => x.rows.length > 1 && rowsIn(b).some(t => x.from < t.date && t.date < x.to));
const sameDays = (a, b) => spans(a, b) || spans(b, a);

function accountsOf(runs) {
  const accounts = [];
  for (const group of connectedRuns(runs)) {
    const distance = a => Math.min(...a.map(g => Math.abs(g.runs.at(-1).after - group.runs[0].before)));
    const shares = a => a.some(g => [...g.pages].some(p => [...group.pages].some(q => p.split('|')[0] === q.split('|')[0])));
    const [home] = accounts.filter(a => !a.some(g => sameDays(g, group))).sort((a, b) => shares(b) - shares(a) || distance(a) - distance(b));
    if (home) home.push(group);
    else accounts.push([group]);
  }
  return accounts;
}

const balancedRows = bank => spreadDayBalances(bank.filter(t => t.date).map(t => ({ ...t, source: t }))).filter(hasBalance);

const MONEY_OUT = /(^| )(הע|העב|העברה|העברת)( |$)/;
const MONEY_IN = /(^| )(הע|העב|העברה|העברת|זיכוי|מבנק|מבנקימ|הפקדה|הפקדת)( |$)/;
const DAYS_APART = 3;
const daysBetween = (a, b) => Math.abs(new Date(a) - new Date(b)) / 86400000;

export function countInternal(t) {
  const out = { ...t };
  delete out.excluded;
  delete out.internal;
  return out;
}

export function excludeInternalTransfers(rows) {
  const accountOf = new Map();
  accountsOf(runsOf(balancedRows(rows.filter(t => !t.manual && t.doc === 'bank')))).forEach((groups, i) => {
    for (const t of groups.flatMap(rowsIn)) accountOf.set(t.source, i);
  });
  const open = [...accountOf.keys()].filter(t => !t.excluded && !t.picked && !t.keep_counted);
  const incoming = open.filter(t => t.type === 'income' && ['אחר', 'העברות'].includes(t.category) && MONEY_IN.test(merchantNorm(t.desc)));
  const pairs = open
    .filter(t => t.type !== 'income' && ['שונות', 'משכורת לחשבון הבית'].includes(t.category) && MONEY_OUT.test(merchantNorm(t.desc)))
    .flatMap(out => incoming
      .filter(t => accountOf.get(t) !== accountOf.get(out) && cents(t.amount) === cents(out.amount) && daysBetween(t.date, out.date) <= DAYS_APART)
      .map(t => ({ out, in: t, days: daysBetween(t.date, out.date) })))
    .sort((a, b) => a.days - b.days);
  const paired = new Map();
  for (const p of pairs) {
    if (paired.has(p.out) || paired.has(p.in)) continue;
    const id = `${p.out.date}|${p.out.amount}|${paired.size / 2}`;
    paired.set(p.out, id);
    paired.set(p.in, id);
  }
  return rows.map(t => (paired.has(t) ? { ...t, excluded: true, internal: paired.get(t) } : t));
}

export function internalTransfers(transactions) {
  const ids = [...new Set(transactions.map(t => t.internal).filter(Boolean))];
  return ids.map(id => {
    const own = transactions.filter(t => t.internal === id);
    return { id, out: own.find(t => t.type !== 'income'), in: own.find(t => t.type === 'income') };
  }).filter(p => p.out && p.in);
}

export function checkStatements(transactions) {
  const bank = transactions.filter(t => !t.manual && t.doc === 'bank');
  const rows = balancedRows(bank);
  const accounts = accountsOf(runsOf(rows)).map(groups => groups
    .flatMap(g => g.runs.map(run => ({ ...run, group: g })))
    .sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to)));
  const gaps = accounts.flatMap(runs => runs.slice(1).map((run, i) => ({
    from: runs[i].to,
    to: run.from,
    net: (run.before - runs[i].after) / 100,
    ...(run.group !== runs[i].group ? { separate: true } : {})
  })));
  const dates = rows.map(t => t.date).sort();
  return { count: rows.length, unchecked: bank.length - rows.length, accounts: accounts.length, firsts: accounts.map(runs => runs[0].first.source), from: dates[0] || null, to: dates.at(-1) || null, gaps };
}

export function cardChargesWithoutDetail(transactions) {
  const rows = transactions.filter(t => !t.manual && !t.excluded && (t.gap || (t.doc === 'bank' && looksLikeCardCharge(t))));
  return { count: rows.length, total: rows.reduce((sum, t) => sum + (Number(t.amount) || 0), 0) };
}
