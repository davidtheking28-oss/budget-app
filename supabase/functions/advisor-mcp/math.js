// advisor-app/src/categories.js
var EXPENSE_CATS = ["מזון לבית", "אוכל בחוץ ובילויים", "פארם", "דלק וחניה", "מתנות לאירועים ולשמחות", "ביגוד והנעלה", "תחב״צ", "כבישי אגרה", "תספורת וקוסמטיקה", "תחביבים", "סיגריות", "חופשה/טיול", "עזרת/שמרטף", "תיקוני רכב", "בריאות", "בעלי חיים", "דמי כיס/ילדים", "יהדות/חגים", "ביטוח לאומי", "ליווי פיננסי", "שונות"];
var FIXED_CATS = ["דיור", "ועד בית", "גז", "ארנונה", "מים וביוב", "חשמל", "תרומות בהוראת קבע", "חינוך, חוגים וקייטנות", "ביטוחים", "הוראת קבע לחסכון", "ריבית על המינוס", "עמלת פעולות בערוץ ישיר", "עמלת SMS", "דמי כרטיס אשראי", "החזר הלוואות + חיוב קבוע", "עסקאות בתשלומים", "מנויים ושירותים"];
var BUDGET_CATS = [...EXPENSE_CATS, ...FIXED_CATS.filter((c) => !EXPENSE_CATS.includes(c))];
var FIXED_CATS_BUSINESS = ["משכורת לחשבון הבית", "שכירות", "ועד בית", "חשמל", "מים וביוב", "ארנונה", "גז", "עמלות וריביות בנקים", "ביטוחים", "מנויים ושירותים", "הוצאות שנתיות (חלק חודשי)", "רואה חשבון", "מקדמות ביטוח לאומי", "מקדמות מס הכנסה", "מע״מ", "החזר הלוואות + חיוב קבוע", "עסקאות בתשלומים", "הוראת קבע לחסכון", "ליווי פיננסי"];
var fixedBaseFor = (mode) => mode === "business" ? FIXED_CATS_BUSINESS : FIXED_CATS;
function fixedCatsFor(data) {
  return [.../* @__PURE__ */ new Set([...fixedBaseFor(data?.businessMode ? "business" : "personal"), ...data?.settings?.customFixedCats || [], ...(data?.fixed_expenses || []).map((row) => row.id)])].filter((category) => typeof category === "string" && category);
}

// advisor-app/src/budget/loanMath.js
var FIRST_ANCHOR = "2026-11";
var round = (value) => Math.round(value * 100) / 100;
var monthIndex = (key) => {
  const [y, m] = key.split("-").map(Number);
  return y * 12 + m - 1;
};
var keyAt = (index) => `${Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, "0")}`;
function scheduledPayment(loan, key) {
  const keys = Object.keys(loan.schedule || {}).filter((k) => k <= key).sort();
  return Number(keys.length ? loan.schedule[keys[keys.length - 1]] : loan.monthly) || 0;
}
function loanAt(loan, key) {
  const asOf = String(loan?.asOf || "").slice(0, 7);
  const anchor = asOf > FIRST_ANCHOR ? asOf : FIRST_ANCHOR;
  const tracked = Number(loan?.remaining) > 0;
  let balance = tracked ? Number(loan.remaining) : null;
  if (key <= anchor) return { monthly: scheduledPayment(loan || {}, key), remaining: balance, ended: false };
  let monthly = 0, before = balance;
  for (let i = monthIndex(anchor) + 1; i <= monthIndex(key); i++) {
    const payment = scheduledPayment(loan, keyAt(i));
    if (!tracked) {
      monthly = payment;
      continue;
    }
    before = balance;
    const interest = balance * (Number(loan.rate) || 0) / 1200;
    monthly = balance > 0 ? round(Math.min(payment, balance + interest)) : 0;
    balance = round(Math.max(0, balance - Math.max(0, monthly - interest)));
    const held = loan.deferShown?.[keyAt(i)];
    if (held != null) balance = held;
  }
  return { monthly, remaining: balance, ended: tracked && before === 0 };
}

// advisor-app/src/budget/monthUtils.js
function mk(y, m) {
  return y + "-" + String(m + 1).padStart(2, "0");
}
var dateFmt = new Intl.DateTimeFormat("he-IL", { day: "2-digit", month: "2-digit", year: "numeric" });
var dateTimeFmt = new Intl.DateTimeFormat("he-IL", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit"
});
var isLegacyInsurance = (t) => t.type === "expense" && t.cat === "בריאות" && (t.recurring || (t.date || "") < "2027-01-01") && /^ביטוח/.test((t.desc || "").trim());
function getMonthTx(transactions, y, m) {
  const prefix = mk(y, m);
  const inMonth = (transactions || []).filter((t) => t.date && t.date.startsWith(prefix));
  const hasStandingInsurance = inMonth.some((t) => t.fx && t.type === "expense" && t.cat === "ביטוחים" && parseFloat(t.amount) > 0);
  return inMonth.filter((t) => !(hasStandingInsurance && isLegacyInsurance(t))).map((t) => isLegacyInsurance(t) ? { ...t, cat: "ביטוחים" } : t);
}
function monthsElapsed(fromKey, toKey) {
  const [fy, fm] = fromKey.split("-").map(Number);
  const [ty, tm] = toKey.split("-").map(Number);
  return (ty - fy) * 12 + (tm - fm);
}
var thisMonth = () => {
  const now = /* @__PURE__ */ new Date();
  return mk(now.getFullYear(), now.getMonth());
};
function loanMonthsLeft(l, key = thisMonth()) {
  const n = parseInt(l?.monthsLeft, 10);
  if (!(n > 0)) return null;
  if (!l.monthsLeftAnchor) return n;
  const paused = Object.keys(l.deferShown || {}).filter((d) => d >= l.monthsLeftAnchor && d < key).length;
  return Math.max(0, n - monthsElapsed(l.monthsLeftAnchor, key) + paused);
}
function isLoanEnded(l, key = thisMonth()) {
  const at = loanAt(l, key);
  return at.remaining === null ? loanMonthsLeft(l, key) === 0 : at.ended;
}
function currentInstallments(p, total, key = thisMonth()) {
  const base = parseFloat(p.current) || 0;
  if (!p.currentAnchor) return base;
  return Math.max(0, Math.min(total, base + monthsElapsed(p.currentAnchor, key)));
}

// advisor-app/src/budget/planHistory.js
var START = "0000-00";
var round2 = (value) => Math.round(value * 100) / 100;
function valueAt(series, key) {
  const keys = Object.keys(series || {}).filter((k) => k <= key).sort();
  return keys.length ? Number(series[keys[keys.length - 1]]) || 0 : 0;
}
function liveAmounts(data) {
  return {
    fixed: Object.fromEntries((data?.fixed_expenses || []).map((row) => [row.id, Number(row.amount) || 0])),
    budgets: Object.fromEntries(Object.entries(data?.budgets || {}).map(([cat, amount]) => [cat, Number(amount) || 0])),
    savings: Object.fromEntries((data?.fixed_expenses || []).filter((row) => row.savings).map((row) => [row.id, row.fromSalary ? "salary" : true]))
  };
}
var nextKey = (key) => {
  const [y, m] = key.split("-").map(Number);
  return mk(m === 12 ? y + 1 : y, m === 12 ? 0 : m);
};
function applySeries(data, history, picker) {
  const pick = typeof picker === "function" ? { fixed: picker, budgets: picker } : picker;
  const rows = new Map((data.fixed_expenses || []).map((row) => [row.id, row]));
  const budgets = { ...data.budgets || {} };
  for (const [cat, series] of Object.entries(history?.fixed || {})) {
    const amount = pick.fixed(series, cat);
    if (amount === null) continue;
    const row = rows.get(cat);
    if (amount > 0 || row?.savings) rows.set(cat, { ...row, id: cat, amount, ...history.savings?.[cat] ? { savings: true } : {}, ...history.savings?.[cat] === "salary" ? { fromSalary: true } : {} });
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
var SOURCE_AMOUNT = {
  loans: (data, key) => (data.loans || []).filter((row) => !row.closed && !row.hidden && !isLoanEnded(row, key)).reduce((sum, row) => sum + loanAt(row, key).monthly, 0),
  payments: (data, key) => (data.payments || []).filter((row) => !row.closed && !row.hidden && Number(row.total) > 0 && currentInstallments(row, Number(row.total), key) < Number(row.total)).reduce((sum, row) => sum + (Number(row.amount) || 0), 0)
};
function planView(data, year, month, today = /* @__PURE__ */ new Date()) {
  if (!data) return data;
  const current = mk(today.getFullYear(), today.getMonth());
  const key = mk(year, month);
  if (key === current) {
    const rolled = rollPlan(data, today);
    return rolled ? { ...data, ...rolled } : data;
  }
  const history = data.settings?.planHistory;
  if (key < current) {
    if (!history) return data;
    const past = applySeries(data, history, (series) => valueAt(series, key));
    past.fixed_expenses = past.fixed_expenses.map((row) => history.salary?.[row.id] ? { ...row, fromSalary: !!valueAt(history.salary[row.id], key) } : row);
    return { ...data, ...past };
  }
  const planned = applySeries(data, history, (series) => Object.keys(series).some((k) => k > current && k <= key) ? valueAt(series, key) : null);
  const fixed = planned.fixed_expenses.flatMap((row) => {
    if (!SOURCE_AMOUNT[row.linkedSource]) return [row];
    const amount = round2(SOURCE_AMOUNT[row.linkedSource](data, key));
    if (amount > 0) {
      planned.budgets[row.id] = amount;
      return [{ ...row, amount }];
    }
    delete planned.budgets[row.id];
    return row.linkedSource === "loans" && (data.loans || []).some((loan) => !loan.closed && !loan.hidden && !isLoanEnded(loan, key)) ? [{ ...row, amount: 0 }] : [];
  });
  return { ...data, fixed_expenses: fixed, budgets: planned.budgets };
}
function rollPlan(data, today = /* @__PURE__ */ new Date()) {
  const current = mk(today.getFullYear(), today.getMonth());
  const history = data?.settings?.planHistory;
  const applied = data?.settings?.planApplied || current;
  if (!history || applied >= current) return null;
  let planHistory = history;
  const live = liveAmounts(data);
  const planned = (kind) => (series, cat) => Object.keys(series).some((k) => k > applied && k <= current) && (live[kind][cat] || 0) === valueAt(series, applied) ? valueAt(series, current) : null;
  for (let month = nextKey(applied); month < current; month = nextKey(month)) {
    for (const row of data.fixed_expenses || []) {
      if (!SOURCE_AMOUNT[row.linkedSource]) continue;
      const amount = round2(SOURCE_AMOUNT[row.linkedSource](data, month));
      for (const kind of ["fixed", "budgets"]) {
        const series = planHistory[kind]?.[row.id] || { [START]: Number(row.amount) || 0 };
        if (valueAt(series, month) !== amount) planHistory = { ...planHistory, [kind]: { ...planHistory[kind], [row.id]: { ...series, [month]: amount } } };
      }
    }
  }
  return {
    ...applySeries(data, history, { fixed: planned("fixed"), budgets: planned("budgets") }),
    settings: { ...data.settings, planHistory, planApplied: current }
  };
}

// advisor-app/src/budget/budgetMath.js
function budgetCarry(data, cat, year, month) {
  const limitIn = (y2, m2) => Number(planView(data, y2, m2)?.budgets?.[cat]) || 0;
  if (!data?.settings?.budgetRollover || !limitIn(year, month)) return 0;
  const prior = [];
  let m = month, y = year;
  for (let i = 0; i < 24; i++) {
    if (m === 0) {
      m = 11;
      y--;
    } else {
      m--;
    }
    const mTx = getMonthTx(data?.transactions, y, m);
    if (!mTx.length) break;
    prior.unshift({ mTx, limit: limitIn(y, m) });
  }
  let carry = 0;
  prior.forEach(({ mTx, limit }) => {
    const spent = mTx.filter((t) => t.type === "expense" && t.cat === cat).reduce((s, t) => s + t.amount, 0);
    carry = limit ? Math.max(0, limit + carry) - spent : 0;
  });
  return carry;
}
function effectiveLimit(data, cat, year, month) {
  const base = planView(data, year, month)?.budgets?.[cat];
  if (!base) return 0;
  return Math.max(0, base + budgetCarry(data, cat, year, month));
}
function effectiveIncome(transactions) {
  const income = (transactions || []).filter((t) => t.type === "income").reduce((s, t) => s + (parseFloat(t.amount) || 0), 0);
  return { income };
}
function monthSummary(data, year, month) {
  const monthTx = getMonthTx(data?.transactions, year, month);
  const now = /* @__PURE__ */ new Date();
  const isCurrent = year === now.getFullYear() && month === now.getMonth();
  const { income } = !isCurrent && !monthTx.length ? { income: 0 } : effectiveIncome(monthTx);
  const expense = monthTx.filter((t) => t.type === "expense").reduce((s, t) => s + t.amount, 0);
  const budgets = planView(data, year, month)?.budgets || {};
  const spentByCat = {};
  monthTx.filter((t) => t.type === "expense").forEach((t) => {
    spentByCat[t.cat] = (spentByCat[t.cat] || 0) + t.amount;
  });
  const totalBudget = Object.keys(budgets).reduce((s, c) => s + effectiveLimit(data, c, year, month), 0);
  const overCats = Object.keys(budgets).filter((c) => budgets[c]).map((c) => ({ cat: c, limit: effectiveLimit(data, c, year, month), spent: spentByCat[c] || 0 })).filter((x) => x.spent > x.limit).map((x) => ({ ...x, over: x.spent - x.limit }));
  const remaining = totalBudget > 0 ? totalBudget - expense : null;
  return { income, expense, net: income - expense, totalBudget, spentByCat, overCats, remaining };
}
function budgetActuals(data, transactions) {
  const fixedNames = new Set(fixedCatsFor(data));
  const coachingIsExpense = true;
  const savingsNames = /* @__PURE__ */ new Set(["הוראת קבע לחסכון", ...(data?.fixed_expenses || []).filter((row) => row.savings).map((row) => row.id)]);
  if (coachingIsExpense) savingsNames.delete("ליווי פיננסי");
  const result = { income: 0, fixed: {}, variable: {}, savings: 0, markShift: 0 };
  (transactions || []).forEach((transaction) => {
    const amount = parseFloat(transaction.amount) || 0;
    if (transaction.type === "income") result.income += amount;
    if (transaction.type !== "expense" && transaction.type !== "saving") return;
    const isSavings = transaction.type === "saving" && !(coachingIsExpense && transaction.cat === "ליווי פיננסי") || savingsNames.has(transaction.cat);
    const bucket = fixedNames.has(transaction.cat) || isSavings ? result.fixed : result.variable;
    bucket[transaction.cat] = (bucket[transaction.cat] || 0) + amount;
    if (isSavings) result.savings += amount;
    else {
      const marked = transaction.fixed ?? (!!transaction.recurring || fixedNames.has(transaction.cat));
      if (marked !== fixedNames.has(transaction.cat)) result.markShift += marked ? amount : -amount;
    }
  });
  return result;
}
export {
  budgetActuals,
  effectiveLimit,
  getMonthTx,
  monthSummary,
  planView
};
