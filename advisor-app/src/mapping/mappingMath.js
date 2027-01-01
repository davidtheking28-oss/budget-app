import { FIXED_KEYS, SAVINGS_KEYS } from './mappingTemplates.js';
import { merchantNorm } from './merchants.js';

const SAVINGS_CATEGORY = 'הוראת קבע לחסכון';

export const MANUAL_PERIOD_MONTHS = 3;

// The mapping covers the last three months, so an amount typed by hand into a variable
// expense category is the total for that period and counts as a third of it per month.
function isPeriodTotal(t) {
  return t.manual && !t.auto && !t.monthly && !SAVINGS_KEYS.includes(t.category) && !FIXED_KEYS.includes(t.category);
}

export function manualMonthly(t) {
  const amount = Number(t.amount) || 0;
  return isPeriodTotal(t) ? amount / MANUAL_PERIOD_MONTHS : amount;
}

export const CARD_CATEGORY = 'אשראי ללא פירוט';
const CARD_CHARGE = /כרטיסי? אשראי|חיוב כרטיס|ישראכרט|ישרכרט|לאומי\s*(קארד|ויזה)|דיינרס|אמריקן אקספרס|אמקס|יורוקרד|מא?סטר\s?קא?רד|מקס\s*איט|max\s*(it|איט)|isracard|visa cal|ויזה\s*כאל|(^|\s)(כאל|max|cal)(\s|$)|חיוב.{0,20}(ויזה|כאל|מקס)|^((הוק|הרשאה|הוראת קבע)\s+)?(מקס|ויזה)(\s+\(.\))?$/i;
const NOT_CARD_CHARGE = /דמי|ביטוח|עמל|הלוו?א|משכנת|סטוק|stock|cal super|max brenner/i;

export function looksLikeCardCharge(t) {
  const desc = String(t.desc || '').replace(/["'`´׳״’.]/g, '').trim();
  return t.type !== 'income' && !NOT_CARD_CHARGE.test(desc) && CARD_CHARGE.test(desc);
}

const digitsOf = text => text.replace(/\D+/g, ' ').trim();

function sameName(a, b) {
  const [x, y] = [merchantNorm(a), merchantNorm(b)];
  if (x === y) return true;
  if (Math.min(x.length, y.length) < 4 || digitsOf(x) !== digitsOf(y)) return false;
  if (x.includes(y) || y.includes(x)) return true;
  let row = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i++) {
    const next = [i];
    for (let j = 1; j <= y.length; j++) next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1)));
    row = next;
  }
  return row.at(-1) <= Math.max(x.length, y.length) * 0.25;
}

function sameLine(a, b) {
  if (typeof a.balance === 'number' && typeof b.balance === 'number') return a.balance === b.balance;
  if (typeof a.day_balance === 'number' && typeof b.day_balance === 'number' && a.day_balance !== b.day_balance) return false;
  if (a.file === b.file) return false;
  const bank = a.doc === 'bank' && b.doc === 'bank' && a.date;
  return a.type === b.type && (bank || a.source_month === b.source_month) && sameName(a.desc, b.desc);
}

export function dropRepeatedAcrossFiles(rows) {
  const pages = new Map();
  const sizes = new Map();
  for (const t of rows) {
    const page = `${t.file}|${t.page ?? ''}`;
    (pages.get(page) || pages.set(page, []).get(page)).push({ ...t });
    sizes.set(t.file, (sizes.get(t.file) || 0) + 1);
  }
  const key = t => t.date + '|' + t.amount;
  const seen = new Map();
  const kept = [];
  for (const own of pages.values()) {
    const taken = new Set();
    const twins = own.map(t => {
      const twin = (seen.get(key(t)) || []).find(k => !taken.has(k) && sameLine(k, t));
      if (twin) taken.add(twin);
      return twin;
    });
    // two card files read in full are either the same statement or two different cards
    const shared = file => twins.filter(k => k?.file === file).length * 2 >= Math.min(own.length, sizes.get(file));
    const fresh = own.filter((t, i) => {
      const twin = twins[i];
      if (!twin || (t.exact && twin.exact && !shared(twin.file))) return true;
      if (typeof twin.balance !== 'number' && typeof t.balance === 'number') twin.balance = t.balance;
      return false;
    });
    for (const t of fresh) (seen.get(key(t)) || seen.set(key(t), []).get(key(t))).push(t);
    kept.push(...fresh);
  }
  return kept;
}

const followingMonth = month => {
  const [y, m] = String(month).split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};
const totalOf = list => list.reduce((sum, n) => sum + n, 0);
const bits = n => n.toString(2).replace(/0/g, '').length;

function groupsOf(count) {
  if (count > 10) return [...Array.from({ length: count }, (_, i) => [i]), Array.from({ length: count }, (_, i) => i)];
  return Array.from({ length: 2 ** count - 1 }, (_, n) => n + 1).sort((a, b) => bits(a) - bits(b)).map(mask => Array.from({ length: count }, (_, i) => i).filter(i => mask & (1 << i)));
}

export function excludeCardTotals(rows) {
  const months = new Map();
  for (const t of rows) {
    if (t.doc !== 'card') continue;
    const units = months.get(t.source_month) || months.set(t.source_month, new Map()).get(t.source_month);
    const unit = `${t.file}|${t.section ?? ''}`;
    units.set(unit, (units.get(unit) || 0) + (Number(t.amount) || 0));
  }
  const details = [...months].sort(([a], [b]) => (a < b ? -1 : 1)).map(([month, units]) => ({ month, open: [...units.values()] }));
  const lumps = rows.filter(t => t.doc === 'bank' && !t.excluded && looksLikeCardCharge(t));
  const covered = new Map();
  const free = month => lumps.filter(t => t.source_month === month && !covered.has(t));
  const monthsToTry = [month => month, followingMonth];

  for (const at of monthsToTry) {
    for (const detail of details) {
      const used = new Set();
      for (const group of groupsOf(detail.open.length)) {
        if (group.some(i => used.has(i))) continue;
        const total = totalOf(group.map(i => detail.open[i]));
        const lump = free(at(detail.month)).find(t => Math.abs(t.amount - total) < 0.01);
        if (!lump) continue;
        covered.set(lump, {});
        group.forEach(i => used.add(i));
      }
      detail.open = detail.open.filter((_, i) => !used.has(i));
    }
  }

  // A statement that equals no charge still replaces one: whatever it does not explain stays counted as its own line.
  const gaps = [];
  for (const at of monthsToTry) {
    for (const detail of details) {
      const total = totalOf(detail.open);
      const options = free(at(detail.month)).sort((a, b) => a.amount - b.amount);
      if (total <= 0 || !options.length) continue;
      const enough = options.find(t => t.amount >= total);
      const chosen = enough ? [enough] : options;
      chosen.forEach(t => covered.set(t, { inexact: true }));
      detail.open = [];
      const gap = Math.round((totalOf(chosen.map(t => t.amount)) - total) * 100) / 100;
      if (gap > 0) gaps.push({ doc: 'card', gap: true, date: chosen[0].date || null, desc: 'חלק מחיוב האשראי שלא מופיע בפירוט', amount: gap, type: 'expense', category: CARD_CATEGORY, source_month: detail.month, file: chosen[0].file });
    }
  }
  return [...rows.map(t => (covered.has(t) ? { ...t, excluded: true, ...covered.get(t) } : t)), ...gaps];
}

function statementMonthCount(allTransactions) {
  return new Set(allTransactions.filter(t => !t.manual).map(t => t.source_month)).size || 1;
}

export function computeCategoryAverages(allTransactions) {
  const transactions = allTransactions.filter(t => !t.excluded);
  const monthCount = statementMonthCount(allTransactions);
  const totals = {};
  for (const t of transactions) {
    if (t.type === 'income') continue;
    totals[t.category] = (totals[t.category] || 0) + (t.manual ? manualMonthly(t) * monthCount : (Number(t.amount) || 0));
  }
  const averages = {};
  for (const cat of Object.keys(totals)) averages[cat] = totals[cat] / monthCount;
  return { averages, monthsCovered: monthCount };
}

// The "מיפוי" only ever captured expenses. Older saved rows have no `type` on
// their transactions at all — treat those as expense so this keeps working for
// mappings uploaded before income capture existed.
const isIncome = t => t.type === 'income';
const isExpense = t => t.type !== 'income';
const isSavingsTransfer = t => isExpense(t) && t.category === SAVINGS_CATEGORY;

export function computeCashflowSummary(allTransactions) {
  const transactions = allTransactions.filter(t => !t.excluded);
  const monthCount = statementMonthCount(allTransactions);

  const sum = list => list.reduce((s, t) => s + (t.manual ? manualMonthly(t) * monthCount : (Number(t.amount) || 0)), 0);

  const income = sum(transactions.filter(isIncome)) / monthCount;
  const expense = sum(transactions.filter(isExpense)) / monthCount;
  const savings = sum(transactions.filter(isSavingsTransfer)) / monthCount;

  return {
    monthsCovered: monthCount,
    income,
    expense,
    savings,
    netInAccount: income - expense,
    netExcludingSavings: income - expense + savings,
    hasIncomeData: transactions.some(isIncome)
  };
}

export function computeExpenseTypeBreakdown(averages, fixedKeys = FIXED_KEYS) {
  let fixed = 0;
  let variable = 0;
  let savings = 0;
  for (const [category, value] of Object.entries(averages)) {
    if (category === SAVINGS_CATEGORY) savings += value;
    else if (fixedKeys.includes(category)) fixed += value;
    else variable += value;
  }
  return [{ name: 'קבועות', value: fixed }, { name: 'משתנות', value: variable }, { name: 'חיסכון', value: savings }].filter(part => part.value !== 0);
}

export function computeMappingRows(allTransactions) {
  const transactions = allTransactions.filter(t => !t.excluded);
  const monthCount = statementMonthCount(allTransactions);
  const sums = { income: {}, expense: {} };
  for (const t of transactions) {
    if (t.manual) continue;
    const bucket = t.type === 'income' ? sums.income : sums.expense;
    bucket[t.category] = (bucket[t.category] || 0) + (Number(t.amount) || 0);
  }
  const rows = { income: [], expense: [] };
  for (const kind of ['income', 'expense']) {
    for (const [category, total] of Object.entries(sums[kind])) {
      if (total > 0) rows[kind].push({ key: 's:' + kind + ':' + category, category, amount: total / monthCount, manual: false });
    }
  }
  for (const t of transactions) {
    if (!t.manual) continue;
    rows[t.type === 'income' ? 'income' : 'expense'].push({ key: 'm:' + t.id, id: t.id, category: t.category, name: t.name, entries: t.entries, desc: t.desc, amount: manualMonthly(t), raw: Number(t.amount) || 0, manual: true, auto: !!t.auto, monthly: !!t.monthly, ...(t.fixedCustom ? { fixedCustom: true } : {}) });
  }
  return rows;
}

export function mortgageMappingAmount(data, transactions) {
  const scenario = data?.mortgage_scenario;
  if (!scenario || scenario.hidden) return 0;
  const recorded = transactions.some(t => !t.excluded && t.type !== 'income' && (t.category === 'משכנתא' || (/משכנת[אה]/.test(t.desc || '') && !/ביטוח/.test(t.desc || ''))));
  return recorded ? 0 : Math.max(0, Number(scenario.monthly) || 0);
}
