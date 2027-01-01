import { createPortal, flushSync } from 'react-dom';
import { BudgetModeContext } from './useClientBudget.js';
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Chart as ChartJS, BarElement, CategoryScale, LinearScale, Tooltip } from 'chart.js';
import { Bar } from 'react-chartjs-2';
import { CHART_PALETTE, chartTheme, fixedCatsFor, fixedBaseFor, expenseCatsFor, budgetCatsFor, INCOME_CATS_BUSINESS, HOME_CATS_BUSINESS, catLabel } from '../categories.js';
import { getMonthTx, MONTH_NAMES, isLoanEnded } from './monthUtils.js';
import { avgMonthFromPlan, avgMonthTotals, avgMonthFor, withAvgMonth } from './avgMonth.js';
import AvgMonthEditor from './AvgMonthEditor.jsx';
import { mergeFixedRows } from './mergeFixed.js';
import { linkedItems } from './linkedItems.js';
import { monthEdits, editPlanMonths, renamePlanHistory, schedulePayments, paymentNumber, recordPlan, liveAmounts, earlierMonthChanges, withPlan } from './planHistory.js';
import { reportError } from '../errorReporter';
import { loanAt, scheduleLoanMonthly } from './loanMath.js';
import { yearFigures } from './yearSummary.js';
import { monthKeyOf, incomeSourcesFor, incomeActualsBySource, budgetActuals, averageMonthSummary, renameExpenseCategories, incomeSourcePatch, isWizardAdjustment } from './budgetMath.js';
import { getCategoryIcon } from '../categoryIcons.jsx';
import Button from '../components/Button.jsx';
import DeleteButton from '../components/DeleteButton.jsx';
import MonthTransactions from './MonthTransactions.jsx';
import { toast } from '../toast.js';
import styles from './BudgetWizard.module.css';
import { fmt, fmtExact } from '../format.js';
import { GUIDANCE_CATEGORY } from '../mapping/mappingTemplates.js';
import Amount from '../components/Amount.jsx';

ChartJS.register(BarElement, CategoryScale, LinearScale, Tooltip);

const SAVINGS_CATEGORY = 'הוראת קבע לחסכון';
const BUSINESS_SALARY = 'משכורת מהעסק';
const isSalaryRow = r => r.fromBusiness === true || r._before?.name === BUSINESS_SALARY;
const isHomeRow = r => HOME_CATS_BUSINESS.includes(r.name);

const topLabels = {
  id: 'topLabels',
  afterDatasetsDraw(chart) {
    const { ctx } = chart;
    const color = getComputedStyle(chart.canvas).color;
    chart.data.datasets.forEach((ds, di) => {
      chart.getDatasetMeta(di).data.forEach((bar, i) => {
        ctx.save();
        ctx.font = '700 15px ' + chartTheme().font;
        ctx.fillStyle = color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(fmt(ds.data[i]), bar.x, bar.y - 8);
        ctx.restore();
      });
    });
  }
};


let rowSequence = 0;

function trackRow(row) { return { ...row, _key: row._key ?? ++rowSequence, _before: { name: row.name, amount: row.amount, day: row.day } }; }

const incomeSignature = r => [r.name, String(r.amount ?? ''), String(r.day ?? ''), !!r.ofBusiness];
const linkedNamesOf = data => (data?.fixed_expenses || []).filter(row => row.linkedSource).map(row => row.id);

const sumRounded = values => values.reduce((s, v) => s + Math.round(parseFloat(v) || 0), 0);

function sumAmounts(list) {
  return list.reduce((s, x) => s + (parseFloat(x.amount) || 0), 0);
}

// Loose match so a suggestion chip doesn't offer a category the advisor already added
// under a different custom name (e.g. "ביטוחים" vs. an existing "ביטוח בריאות") — compares
// the first few characters of each word so a shared root counts as the same category.
function sameCategory(a, b) {
  const words = s => s.trim().split(/\s+/);
  return words(a).some(wa => words(b).some(wb => wa.slice(0, 4) === wb.slice(0, 4)));
}

export default function BudgetWizard({ data, source, save, year, month, focusCategory, onDirtyChange, period, onPeriodChange, onEditLinkedExpense, actionsHost }) {
  const mode = useContext(BudgetModeContext);
  const business = mode === 'business';
  const isSavingsRow = r => r.name === GUIDANCE_CATEGORY || !!(r.savings || r.name === SAVINGS_CATEGORY);
  const countsAsSavings = r => r.name !== GUIDANCE_CATEGORY && isSavingsRow(r);
  const baseFixed = fixedBaseFor(mode);
  const wizardRef = useRef(null);
  useEffect(() => {
    if (!focusCategory) return;
    const frame = requestAnimationFrame(() => {
      const row = [...(wizardRef.current?.querySelectorAll('[data-budget-category]') || [])].find(el => el.dataset.budgetCategory === focusCategory);
      row?.querySelector('input[aria-label^="תקציב"]')?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: 'center' });
    });
    return () => cancelAnimationFrame(frame);
  }, [focusCategory]);
  const [saving, setSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState('idle');
  const [saveProblem, setSaveProblem] = useState('');
  const autoSaveRequested = useRef(false);
  const saveInFlight = useRef(false);
  const retryAutoSave = useRef(false);
  const autoSaveAction = useRef(null);
  const activeSave = useRef(null);
  const flushDraft = useRef(null);
  const [localPeriod, setLocalPeriod] = useState('month');
  const flowPeriod = period ?? localPeriod;
  const setFlowPeriod = onPeriodChange ?? setLocalPeriod;

  const incomeRows = () => {
    const existing = incomeSourcesFor(data?.settings, year, month);
    return (existing.length ? existing.map(s => ({ name: s.name || '', amount: s.amount ?? '', day: s.day ?? '', ...(s.fromBusiness ? { fromBusiness: true } : {}), ...('ofBusiness' in s ? { ofBusiness: !!s.ofBusiness } : {}) })) : (mode === 'business' ? INCOME_CATS_BUSINESS.slice(0, -1) : ['שכר']).map(name => ({ name, amount: '', day: '' }))).map(trackRow);
  };
  const [incomes, setIncomes] = useState(incomeRows);
  const [fixed, setFixed] = useState(() => {
    const existing = Object.fromEntries((data?.fixed_expenses || []).map(f => [f.id, f.amount ?? '']));
    return fixedCatsFor(data).map(name => trackRow({ name, amount: existing[name] ?? '', ...((data?.fixed_expenses || []).find(row => row.id === name)?.savings ? { savings: true } : {}) }));
  });
  const [variable, setVariable] = useState(() => {
    const existing = data?.budgets || {};
    return expenseCatsFor(mode, data).filter(name => name !== GUIDANCE_CATEGORY || Number(existing[name]) > 0).map(name => trackRow({ name, amount: existing[name] ?? '' }));
  });

  const [openedKeys] = useState(() => new Set([...fixed, ...variable].map(row => row._key)));
  const monthKey = monthKeyOf(year, month);
  const currentKey = monthKeyOf(new Date().getFullYear(), new Date().getMonth());
  const linkedAmounts = JSON.stringify((data?.fixed_expenses || []).filter(row => row.linkedSource).map(row => [row.id, row.amount]));
  useEffect(() => {
    const amounts = new Map(JSON.parse(linkedAmounts));
    setFixed(rows => rows.some(row => amounts.has(row.name) && String(row.amount) !== String(amounts.get(row.name)))
      ? rows.map(row => amounts.has(row.name) ? trackRow({ ...row, amount: amounts.get(row.name) }) : row)
      : rows);
    setSavedDraft(draft => {
      const saved = JSON.parse(draft);
      return JSON.stringify({ ...saved, fixed: saved.fixed.map(([name, amount]) => [name, amounts.has(name) ? String(amounts.get(name) ?? '') : amount]) });
    });
  }, [linkedAmounts]);

  const categoryRenames = useMemo(() => Object.fromEntries([...fixed, ...variable]
    .filter(row => row._before?.name && row.name.trim() && row._before.name !== row.name.trim())
    .map(row => [row._before.name, row.name.trim()])), [fixed, variable]);
  const draftData = useMemo(() => ({
    ...data,
    transactions: renameExpenseCategories(data?.transactions, categoryRenames),
    fixed_expenses: fixed.map(row => ({ ...(data?.fixed_expenses || []).find(item => item.id === (row._before?.name || row.name)), id: row.name.trim(), ...(countsAsSavings(row) ? { savings: true } : {}) })),
    settings: { ...data?.settings, customFixedCats: (data?.settings?.customFixedCats || []).map(name => categoryRenames[name] || name) }
  }), [data, categoryRenames, fixed]);

  // Income sources and fixed expenses aren't month-scoped in storage — they're the
  // recurring plan and already apply to every month by default. What's missing is
  // showing this month's actual next to that plan, matched by name (income) / category
  // (fixed), the same way transactions already resolve against them elsewhere.
  const monthTx = useMemo(() => getMonthTx(draftData.transactions, year, month), [draftData, year, month]);
  const monthlyActual = useMemo(() => budgetActuals(draftData, monthTx), [draftData, monthTx]);
  const fixedActual = monthlyActual.fixed;
  const lockedActual = useMemo(() => budgetActuals(draftData, monthTx.filter(t => !isWizardAdjustment(t))), [draftData, monthTx]);
  const fixedNameSet = useMemo(() => new Set(fixedCatsFor(draftData)), [draftData]);
  const lockedFor = name => (fixedNameSet.has(name) ? lockedActual.fixed[name] : lockedActual.variable[name]) || 0;
  const [rowActualEdits, setRowActualEdits] = useState({});
  const [emptyRowsOpen, setEmptyRowsOpen] = useState({});
  const [pickedEmpty, setPickedEmpty] = useState(() => new Set());
  const actualEdits = useMemo(() => Object.fromEntries([...fixed, ...variable]
    .filter(row => Object.hasOwn(rowActualEdits, row._key))
    .map(row => [row.name.trim(), rowActualEdits[row._key]])), [fixed, variable, rowActualEdits]);
  const incomeActual = useMemo(() => incomeActualsBySource(monthTx, incomes), [monthTx, incomes]);
  const variableActualBase = monthlyActual.variable;
  const variableActual = useMemo(() => {
    const map = { ...variableActualBase };
    Object.entries(actualEdits).forEach(([name, v]) => {
      const n = parseFloat(v);
      if (!fixedNameSet.has(name) && Number.isFinite(n) && n >= (lockedActual.variable[name] || 0)) map[name] = n;
    });
    return map;
  }, [variableActualBase, lockedActual, actualEdits, fixedNameSet]);
  const fixedActualFinal = useMemo(() => {
    const map = { ...fixedActual };
    Object.entries(actualEdits).forEach(([name, v]) => {
      const n = parseFloat(v);
      if (fixedNameSet.has(name) && Number.isFinite(n) && n >= (lockedActual.fixed[name] || 0)) map[name] = n;
    });
    return map;
  }, [fixedActual, lockedActual, actualEdits, fixedNameSet]);

  const draftSignature = JSON.stringify({ incomes: incomes.map(incomeSignature), fixed: fixed.map(r => [r.name, String(r.amount ?? '')]), variable: variable.map(r => [r.name, String(r.amount ?? '')]), actualEdits });
  const [savedDraft, setSavedDraft] = useState(draftSignature);
  const dirty = draftSignature !== savedDraft;
  const sourceAmounts = JSON.stringify([(data?.fixed_expenses || []).filter(row => !row.linkedSource).map(row => [row.id, row.amount]), Object.entries(data?.budgets || {}), [...linkedNamesOf(data)]]);
  const sourceIncomes = JSON.stringify(incomeSourcesFor(data?.settings, year, month));
  useEffect(() => {
    const [fixedList, budgetList, linkedList] = JSON.parse(sourceAmounts);
    const saved = JSON.parse(savedDraft), linked = new Set(linkedList);
    const refreshed = (rows, base, list) => {
      const before = new Map(base), now = new Map(list);
      return new Map(rows.filter(row => row.name && !linked.has(row.name) && before.get(row.name) === String(row.amount ?? '') && (Number(now.get(row.name)) || 0) !== (Number(row.amount) || 0)).map(row => [row._key, now.get(row.name) ?? '']));
    };
    const nextFixed = refreshed(fixed, saved.fixed, fixedList), nextVariable = refreshed(variable, saved.variable, budgetList);
    if (!nextFixed.size && !nextVariable.size) return;
    const apply = (rows, next) => rows.map(row => next.has(row._key) ? trackRow({ ...row, amount: next.get(row._key) }) : row);
    const names = (rows, next) => new Map(rows.filter(row => next.has(row._key)).map(row => [row.name, String(next.get(row._key))]));
    const fixedNames = names(fixed, nextFixed), variableNames = names(variable, nextVariable);
    setFixed(rows => apply(rows, nextFixed));
    setVariable(rows => apply(rows, nextVariable));
    setSavedDraft(draft => {
      const base = JSON.parse(draft), swap = (list, next) => list.map(([name, amount]) => [name, next.has(name) ? next.get(name) : amount]);
      return JSON.stringify({ ...base, fixed: swap(base.fixed, fixedNames), variable: swap(base.variable, variableNames) });
    });
  }, [sourceAmounts]);
  useEffect(() => {
    const clean = list => JSON.stringify(list.filter(([name, amount]) => name && amount !== '').map(([name, amount, day, ofBusiness]) => [name.trim(), Number(amount) || 0, parseInt(day, 10) || 0, !!ofBusiness]));
    const fresh = incomeRows(), saved = JSON.parse(savedDraft).incomes, rows = fresh.map(incomeSignature);
    if (JSON.stringify(incomes.map(incomeSignature)) !== JSON.stringify(saved) || clean(rows) === clean(saved)) return;
    setIncomes(fresh);
    setSavedDraft(draft => JSON.stringify({ ...JSON.parse(draft), incomes: rows }));
  }, [sourceIncomes]);
  useEffect(() => { onDirtyChange?.(dirty || saving); }, [dirty, saving, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);
  useEffect(() => {
    if (!dirty && !saving) return;
    const beforeUnload = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [dirty, saving]);
  useEffect(() => { if (!dirty && saveStatus === 'dirty') setSaveStatus('idle'); }, [dirty, saveStatus]);
  useEffect(() => { if (dirty && saveStatus === 'saved') setSaveStatus('dirty'); }, [dirty, saveStatus]);

  const totalIncome = useMemo(() => sumAmounts(incomes), [incomes]);
  const salaryNames = new Set((data?.fixed_expenses || []).filter(row => row.fromSalary).map(row => row.id));
  const paidFixed = fixed.filter(row => !salaryNames.has(row._before?.name || row.name));
  const totalFixed = sumRounded(paidFixed.map(r => r.amount));
  const totalSavings = sumAmounts(paidFixed.filter(countsAsSavings));
  const listedSavings = sumAmounts(paidFixed.filter(isSavingsRow));
  const totalVar = useMemo(() => sumRounded(variable.map(r => r.amount)), [variable]);
  // goal contributions aren't something the advisor enters in this wizard (goal editing
  // lives in the separate יעדים screen) — don't silently deduct them from cash flow here
  const left = totalIncome - (totalFixed + totalVar);

  const totalIncomeActual = useMemo(
    () => monthTx.filter(t => t.type === 'income').reduce((s, t) => s + (parseFloat(t.amount) || 0), 0),
    [monthTx]
  );
  const totalFixedActual = useMemo(() => sumRounded(Object.values(fixedActualFinal)), [fixedActualFinal]) + monthlyActual.markShift;
  const totalVarActual = useMemo(() => sumRounded(Object.values(variableActual)), [variableActual]) - monthlyActual.markShift;
  const actualFlow = totalIncomeActual - (totalFixedActual + totalVarActual);

  // "left"/actualFlow already have the savings standing-order subtracted as an ordinary
  // fixed expense — that's "with a savings deposit". Add it back for the "without" figure.
  const plannedSavings = totalSavings;
  const savingsNames = new Set([SAVINGS_CATEGORY, ...fixed.filter(countsAsSavings).map(row => row.name.trim())]);
  const actualSavings = monthlyActual.savings + Object.entries(actualEdits).reduce((sum, [name, value]) => savingsNames.has(name) && parseFloat(value) >= (lockedActual.fixed[name] || 0) ? sum + parseFloat(value) - (fixedActual[name] || 0) : sum, 0);

  const CT = chartTheme();
  const summaryChartOptions = {
    maintainAspectRatio: false,
    layout: { padding: { top: 28 } },
    animation: ChartJS.defaults.animation === false ? false : { duration: 700, easing: 'easeOutQuart' },
    scales: {
      x: { reverse: true, ticks: { color: CT.text2, font: { family: CT.font, weight: '600' } }, grid: { display: false } },
      y: { display: false, beginAtZero: true, grid: { display: false } }
    },
    plugins: { legend: { display: false }, tooltip: { enabled: false } }
  };
  const chartDataOf = (income, expenses) => ({
    labels: ['הכנסות', 'הוצאות'],
    datasets: [{ data: [income, expenses], backgroundColor: [CT.green, CT.red], hoverBackgroundColor: [CT.greenHover, CT.redHover], borderRadius: 6, barPercentage: 0.45, categoryPercentage: 0.9 }]
  });
  const avg = useMemo(() => averageMonthSummary(data), [data]);
  const avgKey = monthKeyOf(year, month);
  const avgSnap = avgMonthFor(data?.settings, avgKey);
  const avgSnapTotals = avgSnap ? avgMonthTotals(avgSnap) : null;
  const avgMonthLabel = MONTH_NAMES[month] + ' ' + year;
  const actualCard = flowPeriod === 'avg' && avgSnapTotals
    ? { sub: 'הועתק מתקציב ' + avgMonthLabel + ' · אפשר לשנות ולהוריד שורות', income: avgSnapTotals.income, expenses: avgSnapTotals.fixed + avgSnapTotals.variable, flow: avgSnapTotals.flow, savings: avgSnapTotals.savings, fixed: avgSnapTotals.fixed, variable: avgSnapTotals.variable }
    : flowPeriod === 'avg' && avg
    ? { sub: avg.mappedFixed ? 'קבועות מהמיפוי ומהמחשבונים · יתר התנועות בממוצע בפועל' : `ממוצע חודשי על פני ${avg.months === 1 ? 'חודש אחד' : `${avg.months} חודשים`}`, income: avg.income, expenses: avg.fixed + avg.variable, flow: avg.income - avg.fixed - avg.variable, savings: avg.savings, fixed: avg.fixed, variable: avg.variable }
    : { sub: 'מה קרה בפועל', income: totalIncomeActual, expenses: totalFixedActual + totalVarActual, flow: actualFlow, savings: actualSavings, fixed: totalFixedActual, variable: totalVarActual };
  const planIncome = totalIncome || totalIncomeActual;
  const planLeft = planIncome - (totalFixed + totalVar);
  const planCategories = [...paidFixed.filter(r => !countsAsSavings(r)), ...variable].map(r => ({ label: r.name, value: parseFloat(r.amount) || 0 }));
  const actualCategories = [...Object.entries(fixedActualFinal), ...Object.entries(variableActual)].map(([label, value]) => ({ label, value }));
  const summaryCards = [
    { key: 'plan', title: 'תקציב', sub: 'מה תוקצב לחודש הזה', income: planIncome, expenses: totalFixed + totalVar, flow: planLeft, flowNoSavings: planLeft + plannedSavings, breakdown: breakdownOf(totalFixed, totalVar, planLeft), categories: planCategories },
    { key: 'actual', title: flowPeriod === 'avg' ? 'חודש ממוצע' : 'בפועל', sub: actualCard.sub, income: actualCard.income, expenses: actualCard.expenses, flow: actualCard.flow, flowNoSavings: actualCard.flow + actualCard.savings, breakdown: breakdownOf(actualCard.fixed, actualCard.variable, actualCard.flow), categories: flowPeriod === 'avg' ? (avgSnap ? avgSnap.rows.filter(r => r.kind !== 'income' && !r.savings).map(r => ({ label: r.name, value: r.amount })) : null) : actualCategories }
  ];
  if (flowPeriod === 'year') {
    const current = {
      key: monthKey,
      plan: { income: planIncome, fixed: totalFixed, variable: totalVar, savings: plannedSavings, categories: Object.fromEntries(planCategories.map(c => [c.label, c.value])) },
      actual: { income: totalIncomeActual, fixed: totalFixedActual, variable: totalVarActual, savings: actualSavings, categories: Object.fromEntries(actualCategories.map(c => [c.label, c.value])) }
    };
    const totals = yearFigures(source || data, year, mode, current);
    summaryCards.forEach(card => {
      const side = totals[card.key];
      const flow = side.income - side.fixed - side.variable;
      Object.assign(card, { sub: card.key === 'plan' ? 'מה תוקצב בחודשי השנה' : 'מה קרה בפועל השנה', income: side.income, expenses: side.fixed + side.variable, flow, flowNoSavings: flow + side.savings, breakdown: breakdownOf(side.fixed, side.variable, flow), categories: Object.entries(side.categories).map(([label, value]) => ({ label, value })) });
    });
  }
  const savingCats = new Set([...savingsNames, ...(data?.transactions || []).filter(t => t.type === 'saving' && t.cat !== 'ליווי פיננסי').map(t => t.cat)]);
  summaryCards.forEach(card => {
    const saved = card.flowNoSavings - card.flow;
    const [fixedItem] = card.breakdown.items.filter(b => b.label === 'הוצאות קבועות');
    card.savings = saved;
    card.expenses -= saved;
    card.categories = card.categories && [...card.categories.filter(c => !savingCats.has(c.label)), { label: 'חיסכון והשקעות', value: saved }];
    if (saved > 0 && fixedItem) {
      fixedItem.value -= saved;
      card.breakdown.items.splice(card.breakdown.items.indexOf(fixedItem) + 1, 0, { label: 'חיסכון והשקעות', value: saved, color: CHART_PALETTE[2] });
      card.breakdown.items = card.breakdown.items.filter(b => b.value > 0);
    }
  });
  const [years, setYears] = useState(5);
  const [breakdownBy, setBreakdownBy] = useState('type');

  function addRow(setter, name = '', extra = {}) { autoSaveRequested.current = false; setter(prev => [...prev, { ...trackRow({ name, amount: '', ...extra }), _before: {} }]); }
  function updateRow(setter, i, patch) {
    autoSaveRequested.current = Object.values(patch).some(value => String(value).trim() !== '');
    setter(prev => prev.map((r, idx) => idx === i ? { ...r, ...(patch.name !== undefined && countsAsSavings(r) ? { savings: true } : {}), ...patch } : r));
  }
  function removeRow(setter, i) {
    autoSaveRequested.current = true;
    if (setter !== setIncomes) {
      const row = (setter === setFixed ? fixed : variable)[i];
      setRowActualEdits(current => Object.fromEntries(Object.entries(current).filter(([key]) => key !== String(row._key))));
    }
    setter(prev => prev.filter((_, idx) => idx !== i));
  }

  function pickSuggestion(setter, list, name) {
    if (list.some(r => sameCategory(r.name, name))) { toast('כבר ברשימה', 'info'); return; }
    addRow(setter, name);
  }

  async function finish(automatic = false) {
    if (saveInFlight.current) return false;
    autoSaveRequested.current = false;
    const invalid = message => {
      setSaveProblem(message);
      setSaveStatus('invalid');
      if (!automatic) toast(message, 'error');
    };
    const baseline = JSON.parse(savedDraft);
    const submittedDraft = JSON.parse(draftSignature);
    const incomeChanged = JSON.stringify(submittedDraft.incomes) !== JSON.stringify(baseline.incomes);
    const amountOnly = automatic && JSON.stringify(fixed.map(row => row.name)) === JSON.stringify(baseline.fixed.map(row => row[0])) && JSON.stringify(variable.map(row => row.name)) === JSON.stringify(baseline.variable.map(row => row[0]));
    const changedFixed = fixed.filter((row, index) => String(row.amount ?? '') !== baseline.fixed[index]?.[1]);
    const changedVariable = variable.filter((row, index) => String(row.amount ?? '') !== baseline.variable[index]?.[1]);
    const fields = [...fixed, ...variable, ...incomes];
    if (fields.some(row => !row.name.trim() && Number(row.amount) > 0)) { invalid('יש לתת שם לקטגוריה לפני שמירת הסכום.'); return false; }
    if (fields.some(row => row.amount !== '' && (!Number.isFinite(Number(row.amount)) || Number(row.amount) < 0)) || Object.values(actualEdits).some(value => !Number.isFinite(Number(value)) || Number(value) < 0)) {
      invalid('יש להזין סכום תקין שאינו שלילי.');
      return false;
    }
    if (fields.some(row => row.amount === '' && (row._before?.name !== row.name || String(row._before?.amount ?? '') !== ''))) {
      invalid('יש להשלים את הסכום בשורה ששונתה. להזנת סכום אפס כתוב 0.');
      return false;
    }
    const cleanIncomes = incomes.filter(r => r.name.trim() && String(r.amount).trim() !== '' && Number.isFinite(Number(r.amount)) && Number(r.amount) >= 0)
      .map(r => ({ name: r.name.trim(), amount: parseFloat(r.amount) || 0, day: parseInt(r.day, 10) || undefined, ...(r.fromBusiness ? { fromBusiness: true } : {}), ...('ofBusiness' in r ? { ofBusiness: !!r.ofBusiness } : {}) }));
    const existingFunds = new Set((data?.fixed_expenses || []).filter(row => row.savings).map(row => row.id));
    const cleanFixed = fixed.filter(r => r.name.trim() && (parseFloat(r.amount) > 0 || existingFunds.has(r._before?.name)))
      .map(r => ({ id: r.name.trim(), amount: parseFloat(r.amount) || 0, ...(r.savings ? { savings: true } : {}) }));
    const cleanVar = variable.filter(r => r.name.trim() && parseFloat(r.amount) > 0);

    const incomeNames = new Set();
    const duplicateIncome = cleanIncomes.find(row => {
      const name = row.name.toLowerCase();
      if (incomeNames.has(name)) return true;
      incomeNames.add(name);
      return false;
    });
    if (duplicateIncome && (incomeChanged || !amountOnly)) { invalid('מקור הכנסה כפול: ' + duplicateIncome.name + '. יש לתת שם שונה לכל מקור.'); return false; }
    const categoryNames = new Set();
    const duplicateCategory = [...fixed, ...variable].map(row => row.name.trim()).filter(Boolean).find(name => {
      const key = name.toLowerCase();
      if (categoryNames.has(key)) return true;
      categoryNames.add(key);
      return false;
    });
    if (duplicateCategory) { invalid('קטגוריה כפולה: ' + duplicateCategory + '. יש להשאיר שורה אחת לכל קטגוריה.'); return false; }



    if (Object.hasOwn(actualEdits, '')) { invalid('יש לתת שם לקטגוריה לפני שמירת הסכומים בפועל.'); return false; }

    const typedActuals = Object.entries(actualEdits).filter(([, value]) => String(value).trim() !== '');
    const belowRecorded = typedActuals.find(([name, value]) => (parseFloat(value) || 0) < lockedFor(name));
    if (belowRecorded) {
      invalid('לא ניתן להקטין את הסכום בפועל מתחת למה שכבר נרשם. יש לערוך או למחוק את העסקאות בתזרים.');
      if (!automatic) wizardRef.current?.querySelector('input[aria-invalid="true"]')?.focus();
      return false;
    }

    const today = new Date();
    const adjustmentDate = `${monthKeyOf(year, month)}-${year === today.getFullYear() && month === today.getMonth() ? String(today.getDate()).padStart(2, '0') : '01'}`;
    const changedActuals = typedActuals.filter(([cat, v]) => Math.abs((parseFloat(v) || 0) - ((fixedNameSet.has(cat) ? fixedActual[cat] : variableActualBase[cat]) || 0)) >= 0.005);
    const changedCats = new Set(changedActuals.map(([cat]) => cat));
    const adjustmentsFor = cur => {
      const curTx = getMonthTx(renameExpenseCategories(cur.transactions, categoryRenames), year, month);
      const curLocked = budgetActuals(draftData, curTx.filter(t => !isWizardAdjustment(t)));
      const curLockedFor = name => (fixedNameSet.has(name) ? curLocked.fixed[name] : curLocked.variable[name]) || 0;
      const replaced = new Set(curTx.filter(t => isWizardAdjustment(t) && changedCats.has(t.cat)).map(t => t.id));
      const adjustments = changedActuals
        .map(([cat, v]) => ({ cat, delta: (parseFloat(v) || 0) - curLockedFor(cat) }))
        .filter(a => a.delta >= 0.005)
        .map((a, i) => ({ id: 'adj' + Date.now() + '_' + i, type: savingsNames.has(a.cat) ? 'saving' : 'expense', cat: a.cat, desc: 'התאמת ביצוע (אשף תקציב)', amount: Math.round(a.delta * 100) / 100, date: adjustmentDate, recurring: false }));
      return { adjustments, replaced, keptTx: list => (list || []).filter(t => !replaced.has(t.id)) };
    };

    retryAutoSave.current = automatic;
    saveInFlight.current = true;
    setSaveProblem('');
    setSaving(true);
    setSaveStatus('saving');
    const build = cur => {
      const { adjustments, replaced, keptTx } = adjustmentsFor(cur);
      if (monthKey !== currentKey) {
        const linked = new Set((data?.fixed_expenses || []).filter(row => row.linkedSource).map(row => row.id));
        const edits = [
          ...monthEdits(fixed.map(row => ({ ...row, linked: linked.has(row.name) })), new Map(baseline.fixed), 'fixed'),
          ...monthEdits(variable, new Map(baseline.variable), 'budgets')
        ];
        if (monthKey > currentKey) {
          const edited = new Set(edits.map(e => e.cat));
          variable.filter(row => row.name.trim() && !edited.has(row.name.trim())).forEach(row => edits.push({ kind: 'budgets', cat: row.name.trim(), value: Number(row.amount) || 0 }));
          fixed.filter(row => row.name.trim() && !linked.has(row.name) && !edited.has(row.name.trim())).forEach(row => edits.push({ kind: 'fixed', cat: row.name.trim(), value: Number(row.amount) || 0 }));
        }
        const added = (list, known) => list.map(row => row.name.trim()).filter(name => name && !known.includes(name));
        const funds = fixed.filter(row => row.savings && row.name.trim() && !(cur.fixed_expenses || []).some(item => item.id === row.name.trim()));
        return {
          settings: {
            ...(cur.settings || {}),
            customCats: [...new Set([...(cur.settings?.customCats || []), ...added(variable, budgetCatsFor(mode))])],
            customFixedCats: [...new Set([...(cur.settings?.customFixedCats || []), ...added(fixed, baseFixed)])],
            ...(incomeChanged ? incomeSourcePatch(cur.settings, cleanIncomes, year, month) : {}),
            ...editPlanMonths(cur, edits, monthKey)
          },
          ...(funds.length ? { fixed_expenses: [...(cur.fixed_expenses || []), ...funds.map(row => ({ id: row.name.trim(), amount: 0, savings: true }))] } : {}),
          ...(adjustments.length || replaced.size ? { transactions: [...adjustments, ...keptTx(cur.transactions)] } : {})
        };
      }
      if (amountOnly) {
        const nextBudgets = { ...(cur.budgets || {}) };
        [...changedFixed, ...changedVariable].forEach(row => {
          const amount = Number(row.amount) || 0;
          if (amount > 0) nextBudgets[row.name.trim()] = amount;
          else delete nextBudgets[row.name.trim()];
        });
        let nextFixed = [...(cur.fixed_expenses || [])];
        changedFixed.forEach(row => {
          const name = row.name.trim(), prior = nextFixed.find(item => item.id === name);
          nextFixed = nextFixed.filter(item => item.id !== name);
          if (Number(row.amount) > 0 || prior?.savings) nextFixed.push({ ...prior, id: name, amount: Number(row.amount) || 0, ...(countsAsSavings(row) ? { savings: true } : {}) });
        });
        return {
          budgets: nextBudgets,
          ...(incomeChanged ? { settings: { ...(cur.settings || {}), ...incomeSourcePatch(cur.settings, cleanIncomes, year, month) } } : {}),
          ...(changedFixed.length ? { fixed_expenses: nextFixed } : {}),
          ...(adjustments.length || replaced.size ? { transactions: [...adjustments, ...keptTx(cur.transactions)] } : {})
        };
      }
      const nextBudgets = { ...(cur.budgets || {}) };
      Object.keys(categoryRenames).forEach(name => { delete nextBudgets[name]; });
      const knownNames = new Set([...baseline.fixed, ...baseline.variable].map(row => row[0]));
      const openedWith = new Map([...baseline.fixed, ...baseline.variable]);
      const untouched = new Set([...fixed, ...variable].filter(row => openedWith.get(row.name) === String(row.amount ?? '')).map(row => row.name.trim()));
      const mergedFixed = mergeFixedRows(cur.fixed_expenses, cleanFixed, categoryRenames, knownNames, untouched);
      const keptNames = new Set(cleanVar.map(row => row.name.trim()));
      Object.keys(nextBudgets).forEach(c => { if (!baseFixed.includes(c) && knownNames.has(c) && !untouched.has(c) && !keptNames.has(c)) delete nextBudgets[c]; });
      // keep the Budget tab's per-category budgets in sync with this fixed-expenses list,
      // so the two screens don't show different numbers for the same fixed category
      (cur.fixed_expenses || []).forEach(f => { if (!mergedFixed.some(r => r.id === f.id)) delete nextBudgets[f.id]; });
      mergedFixed.forEach(r => { nextBudgets[r.id] = r.amount; });
      cleanVar.filter(r => !untouched.has(r.name.trim())).forEach(r => { nextBudgets[r.name.trim()] = parseFloat(r.amount); });
      return {
        settings: {
          ...(cur.settings || {}),
          customCats: [...new Set([...(cur.settings?.customCats || []).map(name => categoryRenames[name] || name), ...cleanVar.map(row => row.name.trim()).filter(name => !budgetCatsFor(mode).includes(name))])],
          customFixedCats: [...new Set([...(cur.settings?.customFixedCats || []).map(name => categoryRenames[name] || name), ...cleanFixed.map(row => row.id).filter(name => !baseFixed.includes(name))])],
          ...(incomeChanged ? incomeSourcePatch(cur.settings, cleanIncomes, year, month) : {}),
          ...(Object.keys(categoryRenames).length ? { planHistory: renamePlanHistory(cur.settings?.planHistory || recordPlan(undefined, liveAmounts(cur), currentKey), categoryRenames) } : {})
        },
        fixed_expenses: mergedFixed,
        budgets: nextBudgets,
        ...(adjustments.length || replaced.size || Object.keys(categoryRenames).length ? { transactions: [...adjustments, ...renameExpenseCategories(keptTx(cur.transactions), categoryRenames)] } : {})
      };
    };
    let blocked = null;
    const ok = await save(cur => {
      blocked = null;
      const patch = build(cur);
      const stray = earlierMonthChanges(cur, { ...cur, ...withPlan(cur, patch) }, monthKey, Object.entries(categoryRenames).flat());
      if (!stray.length) return patch;
      blocked = stray;
      return null;
    });
    saveInFlight.current = false;
    setSaving(false);
    if (blocked) {
      const [first] = blocked;
      const [y, m] = first.month.split('-').map(Number);
      reportError({ kind: 'plan-guard', message: `save of ${monthKey} would change earlier months`, stack: JSON.stringify(blocked.slice(0, 10)) });
      setSaveProblem(`השמירה נעצרה כי היא הייתה משנה גם את ${MONTH_NAMES[m - 1]} ${y} (${first.cat}). השינויים נשארו בטופס והתקלה דווחה.`);
      setSaveStatus('invalid');
      return false;
    }
    setSaveStatus(ok === false ? 'error' : 'saved');
    if (ok === false) return false;
    flushSync(() => {
    setSavedDraft(JSON.stringify({ ...(amountOnly ? { ...baseline, incomes: incomeChanged ? submittedDraft.incomes : baseline.incomes, fixed: submittedDraft.fixed, variable: submittedDraft.variable } : JSON.parse(draftSignature)), actualEdits: {} }));
    if (!amountOnly || incomeChanged) setIncomes(rows => rows.map(row => { const submitted = incomes.find(item => item._key === row._key); return submitted && row.name === submitted.name && row.amount === submitted.amount && row.day === submitted.day ? trackRow(row) : row; }));
    setFixed(rows => rows.map(row => { const submitted = fixed.find(item => item._key === row._key); return submitted && row.name === submitted.name && row.amount === submitted.amount && row.day === submitted.day ? trackRow(row) : row; }));
    setVariable(rows => rows.map(row => { const submitted = variable.find(item => item._key === row._key); return submitted && row.name === submitted.name && row.amount === submitted.amount && row.day === submitted.day ? trackRow(row) : row; }));
    setRowActualEdits(current => Object.fromEntries(Object.entries(current).filter(([key, value]) => value !== rowActualEdits[key])));
    });
    if (!automatic) toast('התקציב נשמר ועבר לאפליקציה של הלקוח', 'success');
    return true;
  }

  async function copyToAvgMonth() {
    if (avgSnap && !window.confirm('להחליף את העותק של ' + avgMonthLabel + ' בתקציב הנוכחי?')) return;
    const snapshot = avgMonthFromPlan(incomes, paidFixed.map(r => countsAsSavings(r) ? { ...r, savings: true } : r), variable, avgKey);
    const ok = await save(cur => ({ settings: { ...(cur.settings || {}), avgMonths: withAvgMonth(cur.settings, avgKey, snapshot) } }));
    if (ok !== false) toast('התקציב של ' + avgMonthLabel + ' הועתק לחודש הממוצע. אפשר להוריד ממנו שורות.', 'success');
  }
  function saveAvgRows(rows) {
    save(cur => ({ settings: { ...(cur.settings || {}), avgMonths: withAvgMonth(cur.settings, avgKey, { ...avgMonthFor(cur.settings, avgKey), rows }) } }));
  }
  const copyButton = <Button onClick={copyToAvgMonth}>{avgSnap ? 'העתק שוב מתקציב' : 'העתק מתקציב'}</Button>;
  async function resetAvgMonth() {
    if (!window.confirm('לחזור לחודש הממוצע שמחושב מהתנועות? העותק של התקציב יימחק.')) return;
    await save(cur => ({ settings: { ...(cur.settings || {}), avgMonths: withAvgMonth(cur.settings, avgKey, null) } }));
  }

  function requestSave(automatic = false) {
    if (activeSave.current) return activeSave.current;
    const pending = finish(automatic).catch(() => {
      saveInFlight.current = false;
      setSaving(false);
      setSaveStatus('error');
      return false;
    }).finally(() => { if (activeSave.current === pending) activeSave.current = null; });
    activeSave.current = pending;
    return pending;
  }
  useLayoutEffect(() => {
    autoSaveAction.current = () => requestSave(true);
    flushDraft.current = async () => {
      autoSaveRequested.current = false;
      if (activeSave.current) {
        if (await activeSave.current === false) return false;
        return flushDraft.current();
      }
      if (!dirty) return true;
      if (await requestSave(true) === false) return false;
      return flushDraft.current();
    };
  });
  useEffect(() => {
    const beforeNavigate = event => event.detail.pending.push(flushDraft.current());
    window.addEventListener('budget:before-navigate', beforeNavigate);
    return () => window.removeEventListener('budget:before-navigate', beforeNavigate);
  }, []);
  useEffect(() => {
    if (!dirty || saving || !autoSaveRequested.current) return;
    const timer = setTimeout(() => {
      if (autoSaveRequested.current) autoSaveAction.current?.();
    }, 700);
    return () => clearTimeout(timer);
  }, [draftSignature, dirty, saving]);

  function breakdownOf(fixedValue, varValue, freeValue) {
    const items = [
      { label: 'הוצאות קבועות', value: fixedValue, color: CHART_PALETTE[0] },
      { label: 'תקציב משתנה', value: varValue, color: CHART_PALETTE[1] },
      { label: 'נותר פנוי', value: Math.max(0, freeValue), color: CHART_PALETTE[5] }
    ].filter(b => b.value > 0);
    return { items, total: items.reduce((sum, b) => sum + b.value, 0) || 1 };
  }

  function categoryBreakdown(categories, freeValue) {
    const sorted = categories.filter(c => c.value > 0).sort((a, b) => b.value - a.value);
    const top = sorted.slice(0, 6);
    const rest = sorted.slice(6).reduce((sum, c) => sum + c.value, 0);
    const items = [
      ...top.map((c, i) => ({ label: c.label, value: c.value, color: CHART_PALETTE[i % CHART_PALETTE.length] })),
      ...(rest > 0 ? [{ label: 'אחר', value: rest, color: CHART_PALETTE[6 % CHART_PALETTE.length] }] : []),
      ...(freeValue > 0 ? [{ label: 'נותר פנוי', value: freeValue, color: CHART_PALETTE[5] }] : [])
    ];
    return { items, total: items.reduce((sum, b) => sum + b.value, 0) || 1 };
  }

  function transactionDetails(name, income = false) {
    const matches = transaction => income
      ? transaction.type === 'income' && (transaction.desc || '').trim().toLowerCase() === name.trim().toLowerCase()
      : (transaction.type === 'expense' || transaction.type === 'saving') && (categoryRenames[transaction.cat] || transaction.cat) === name;
    const count = getMonthTx(data?.transactions, year, month).filter(matches).length;
    if (!count || (income && count === 1)) return null;
    return (
      <details className={styles.transactionDetails} data-budget-transactions>
        <summary aria-label={`העסקאות שנרשמו · ${count} · ${name || 'שורה חדשה'}`}>העסקאות שנרשמו · {count}</summary>
        <div className={styles.txPanel}>
          <MonthTransactions data={data} save={save} mode={mode} year={year} month={month} transactionFilter={matches} embedded />
        </div>
      </details>
    );
  }

  async function saveLoanMonthly(loan, value) {
    const amount = Number(value);
    if (value === '' || !Number.isFinite(amount) || amount < 0 || amount === loanAt(loan, monthKey).monthly) return;
    const ok = await save(cur => ({ loans: (cur.loans || []).map(item => item.id === loan.id ? { ...item, ...scheduleLoanMonthly(item, monthKey, amount) } : item) }));
    if (ok !== false) toast('ההחזר עודכן מ' + MONTH_NAMES[month] + ' ' + year, 'success');
  }

  function loanDetails(row) {
    const loans = (data?.loans || []).filter(loan => !loan.closed && !loan.hidden && !isLoanEnded(loan, monthKey));
    if (!loans.length) return null;
    return (
      <details className={styles.transactionDetails} data-budget-transactions>
        <summary aria-label={`פירוט ושינוי החזר · ${loans.length} · ${row.name}`}>פירוט ושינוי החזר · {loans.length}</summary>
        <div className={styles.transactionPanel}>
          {loans.map(loan => {
            const state = loanAt(loan, monthKey);
            return (
              <div className={styles.flowLine + ' ' + styles.loanLine} key={loan.id}>
                <span>{loan.name || 'הלוואה'}{monthKey >= currentKey && state.remaining !== null && <> · יתרה אחרי החודש {fmt(state.remaining)}</>}</span>
                {monthKey < currentKey ? <span>{fmt(state.monthly)}</span> : <input
                  key={state.monthly}
                  className={styles.tblInput + ' ' + styles.loanInput}
                  type="number"
                  inputMode="decimal"
                  min="0"
                  aria-label={'החזר חודשי · ' + (loan.name || 'הלוואה')}
                  defaultValue={state.monthly}
                  onBlur={event => saveLoanMonthly(loan, event.target.value)}
                  onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}
                />}
              </div>
            );
          })}
          {monthKey >= currentKey && <p className={styles.incomeHint}>שינוי כאן חל מ{MONTH_NAMES[month]} {year} והלאה. חודשים קודמים לא משתנים.</p>}
        </div>
      </details>
    );
  }

  async function savePayments(event) {
    event.preventDefault();
    const form = event.currentTarget.elements;
    const total = form.total.value === '' ? 0 : Number(form.total.value);
    const start = form.start.value;
    if (!Number.isInteger(total) || total < 0 || total > 120) { toast('מספר התשלומים צריך להיות בין 1 ל-120', 'error'); return; }
    if (total && (!start || start > currentKey || paymentNumber(start, currentKey) > total)) { toast('התשלום של החודש הנוכחי צריך להיות בתוך הפריסה', 'error'); return; }
    const ok = await save(cur => schedulePayments(cur, GUIDANCE_CATEGORY, total, start));
    if (ok !== false) toast(total ? 'פריסת התשלומים נשמרה' : 'הליווי מוגדר ללא מועד סיום', 'success');
  }

  function paymentDetails(row) {
    if (row.name !== GUIDANCE_CATEGORY || !(data?.fixed_expenses || []).some(item => item.id === row.name && item.amount > 0)) return null;
    const plan = data?.settings?.paymentPlans?.[row.name];
    const number = plan ? paymentNumber(plan.start, monthKey) : 0;
    const status = !plan ? 'הגדרת תשלומים' : plan.total === 1 ? 'תשלום אחד' : number >= 1 && number <= plan.total ? `תשלום ${number} מתוך ${plan.total}` : `${plan.total} תשלומים`;
    return (
      <details className={styles.transactionDetails} data-budget-transactions>
        <summary aria-label={status + ' · ' + row.name}>{status}</summary>
        {monthKey === currentKey ? (
          <form className={styles.transactionPanel} onSubmit={savePayments} noValidate>
            <div className={styles.flowLine}><label htmlFor="payments-total">מספר תשלומים (1 = פעם אחת)</label><input id="payments-total" name="total" className={styles.tblInput + ' ' + styles.loanInput} type="number" inputMode="numeric" min="1" max="120" defaultValue={plan?.total ?? ''} /></div>
            <div className={styles.flowLine}><label htmlFor="payments-start">חודש התשלום הראשון</label><input id="payments-start" name="start" className={styles.tblInput + ' ' + styles.loanInput} type="month" max={currentKey} defaultValue={plan?.start ?? currentKey} /></div>
            <p className={styles.incomeHint}>אחרי התשלום האחרון השורה יורדת מהתקציב. להשאיר ריק אם אין מועד סיום.</p>
            <Button type="submit">שמור תשלומים</Button>
          </form>
        ) : <div className={styles.transactionPanel}><p className={styles.incomeHint}>שינוי הפריסה אפשרי מהחודש הנוכחי.</p></div>}
      </details>
    );
  }

  function sourceDetails(row) {
    const source = data?.fixed_expenses?.find(item => item.id === (row._before?.name || row.name))?.linkedSource;
    if (source === 'loans' && monthKey >= currentKey) return loanDetails(row);
    const items = monthKey < currentKey ? [] : linkedItems(data, source);
    if (!items.length) return null;
    return (
      <details className={styles.transactionDetails} data-budget-transactions>
        <summary aria-label={`פירוט · ${items.length} · ${row.name}`}>פירוט · {items.length}</summary>
        <div className={styles.transactionPanel}>
          {items.map((item, i) => <div className={styles.flowLine} key={i}><span>{item.name}</span><span>{fmt(item.amount)}</span></div>)}
        </div>
      </details>
    );
  }

  function tableList(list, setter, placeholder, actualOf, editableActual = false, rowFilter = () => true, newRow = {}, canAdd = true) {
    const isEmptyRow = r => !!r._before?.name && !((data?.loans || []).some(loan => !loan.closed && !loan.hidden && !isLoanEnded(loan, monthKey)) && data?.fixed_expenses?.find(item => item.id === r._before.name)?.linkedSource === 'loans') && r._before.name !== focusCategory && !(parseFloat(r._before.amount) > 0) && !(parseFloat(actualOf(r._before.name.trim(), r._before.amount)) > 0);
    const emptyOpen = emptyRowsOpen[placeholder] ?? false;
    const emptyCount = list.filter(r => rowFilter(r) && isEmptyRow(r) && !pickedEmpty.has(r._key)).length;
    return (
      <>
        <div className={styles.tbl}>
          <div className={styles.tblHead}>
            <span>קטגוריה</span>
            <span>תקציב</span>
            <span>בפועל</span>
            <span />
          </div>
          {list.map((r, i) => rowFilter(r) && (pickedEmpty.has(r._key) || !isEmptyRow(r)) && ((() => {
            const actual = rowActualEdits[r._key] ?? (Math.round((actualOf(r.name.trim(), r.amount) || 0) * 100) / 100);
            const over = (parseFloat(actual) || 0) > (parseFloat(r.amount) || 0);
            const recorded = lockedFor(r.name.trim());
            const belowRecorded = String(actual).trim() !== '' && (parseFloat(actual) || 0) < recorded;
            const errorId = 'budget-actual-' + encodeURIComponent(r.name);
            return (
              <div className={styles.tblRow + (r.name === focusCategory ? ' ' + styles.categoryFocused : '')} data-budget-category={r.name} key={r._key}>
                <div className={styles.tblName}>
                  <span className={styles.itemIcon} aria-hidden="true">{getCategoryIcon(r.name)}</span>
                  <input
                    className={styles.itemName}
                    aria-label="שם"
                    onBlur={() => { if (r.name !== r.name.trim()) updateRow(setter, i, { name: r.name.trim() }); }}
                    readOnly={!!data?.fixed_expenses?.find(item => item.id === (r._before?.name || r.name))?.linkedSource || (monthKey !== currentKey && openedKeys.has(r._key)) || (business && HOME_CATS_BUSINESS.includes(r._before?.name))}
                    title={data?.fixed_expenses?.find(item => item.id === (r._before?.name || r.name))?.linkedSource ? 'שם ההוצאה מסונכרן מהמקור שלה' : monthKey !== currentKey && openedKeys.has(r._key) ? 'שינוי שם אפשרי מהחודש הנוכחי' : undefined}
                    placeholder={placeholder}
                    data-changed={String(r.name ?? '') !== String(r._before?.name ?? '')}
                    value={r.name}
                    onChange={e => updateRow(setter, i, { name: e.target.value })}
                  />
                  {data?.fixed_expenses?.find(item => item.id === (r._before?.name || r.name))?.linkedSource && <button type="button" onClick={() => onEditLinkedExpense?.(data.fixed_expenses.find(item => item.id === (r._before?.name || r.name)).linkedSource)} className={styles.sourceEdit}>עריכה במקור</button>}
                </div>
                <div className={styles.formattedAmount + " " + styles.tableAmount}>
                <input
                  className={styles.tblInput}
                  type="number"
                  inputMode="decimal"
                    onWheel={event => event.currentTarget.blur()}
                    onKeyDown={event => { if (event.key === 'ArrowUp' || event.key === 'ArrowDown') event.preventDefault(); }}
                  readOnly={!!data?.fixed_expenses?.find(item => item.id === (r._before?.name || r.name))?.linkedSource}
                  title={data?.fixed_expenses?.find(item => item.id === (r._before?.name || r.name))?.linkedSource ? 'הסכום מסונכרן מהמקור. לעריכה פתח את מקור ההוצאה.' : undefined}
                  aria-label={'תקציב · ' + (r.name || 'שורה חדשה')}
                  placeholder="0"
                  data-changed={String(r.amount ?? '') !== String(r._before?.amount ?? '')}
                  value={r.amount}
                  onChange={e => updateRow(setter, i, { amount: e.target.value })}
                />
                  <span className={styles.amountPreview} aria-hidden="true">{fmtExact(r.amount)}</span>
                </div>
                {editableActual ? (
                  <div className={styles.formattedAmount + " " + styles.tableAmount + (over ? " " + styles.tblOverText : "")}>
                  <input
                    className={styles.tblInput + (over ? ' ' + styles.tblOver : '')}
                    type="number"
                    inputMode="decimal"
                    onWheel={event => event.currentTarget.blur()}
                    onKeyDown={event => { if (event.key === 'ArrowUp' || event.key === 'ArrowDown') event.preventDefault(); }}
                    aria-invalid={belowRecorded || undefined}
                    aria-describedby={belowRecorded ? errorId : undefined}
                    min={lockedFor(r.name.trim())}
                    aria-label={'בפועל · ' + (r.name || 'שורה חדשה')}
                    placeholder="0"
                    data-changed={rowActualEdits[r._key] !== undefined && String(rowActualEdits[r._key]) !== String((actualOf(r.name.trim(), r.amount) || ''))}
                    value={rowActualEdits[r._key] ?? (actualOf(r.name.trim(), r.amount) || '')}
                    onChange={e => { autoSaveRequested.current = e.target.value !== ''; setRowActualEdits(prev => ({ ...prev, [r._key]: e.target.value })); }}
                    onBlur={e => { if (e.target.value === '') setRowActualEdits(({ [r._key]: _cleared, ...rest }) => rest); }}
                  />
                    <span className={styles.amountPreview} aria-hidden="true">{fmtExact(actual)}</span>
                  </div>
                ) : (
                  <div className={styles.tblValue + (over ? ' ' + styles.tblOverText : '')}>{fmt(actual)}</div>
                )}
                {monthKey !== currentKey && data?.fixed_expenses?.find(item => item.id === (r._before?.name || r.name))?.linkedSource ? <span /> : <DeleteButton title={`מחק · ${r.name || 'שורה'}`} onClick={() => removeRow(setter, i)} />}
                {belowRecorded && <p className={styles.actualError} id={errorId} role="alert">כבר נרשמו {fmtExact(recorded)}. כדי להקטין את הסכום בפועל יש לערוך או למחוק את העסקאות בתזרים.</p>}
                {paymentDetails(r)}{sourceDetails(r)}{transactionDetails(r.name.trim())}
              </div>
            );
          })()))}
        </div>
        {emptyCount > 0 && <Button variant="ghost" aria-expanded={emptyOpen} onClick={() => setEmptyRowsOpen(prev => ({ ...prev, [placeholder]: !emptyOpen }))}>{emptyOpen ? 'סגור' : '+ הוסף קטגוריה מהרשימה'}</Button>}
        {emptyOpen && emptyCount > 0 && (
          <div className={styles.chips}>
            {list.filter(r => rowFilter(r) && isEmptyRow(r) && !pickedEmpty.has(r._key)).map(r => (
              <button type="button" key={r._key} className={styles.chip} onClick={() => { setPickedEmpty(prev => new Set(prev).add(r._key)); setEmptyRowsOpen(prev => ({ ...prev, [placeholder]: false })); }}>
                {getCategoryIcon(r.name)}{catLabel(r.name)}
              </button>
            ))}
          </div>
        )}
        {canAdd && <Button variant="ghost" onClick={() => addRow(setter, '', newRow)}>{editableActual && list === variable ? '+ קטגוריה' : '+ הוסף שורה'}</Button>}
      </>
    );
  }

  function rowList(list, setter, placeholder, suggestions, actualOf, compact = false, dayField = false, editableActual = false) {
    const dayBox = (r, i) => dayField && (
      <div className={styles.itemAmountBox}>
        <div className={styles.itemAmountBoxLabel}>יום בחודש</div>
        <input
          className={styles.itemAmountInput}
          type="number"
          inputMode="numeric"
          min="1"
          max="28"
          aria-label="יום קבלת ההכנסה בחודש"
          placeholder="—"
          data-changed={String(r.day ?? '') !== String(r._before?.day ?? '')}
          value={r.day || ''}
          onChange={e => updateRow(setter, i, { day: e.target.value })}
        />
      </div>
    );

    const amounts = (r, i) => (
      <>
        <div className={styles.itemAmountBox}>
          <div className={styles.itemAmountBoxLabel}>{actualOf ? 'תקציב' : 'סכום'}</div>
          <div className={styles.formattedAmount}>
          <input
            className={styles.itemAmountInput}
            type="number"
            inputMode="decimal"
                    onWheel={event => event.currentTarget.blur()}
                    onKeyDown={event => { if (event.key === 'ArrowUp' || event.key === 'ArrowDown') event.preventDefault(); }}
            aria-label={actualOf ? 'תכנון הכנסה · ' + (r.name || 'מקור חדש') : 'סכום חודשי'}
            readOnly={!business && isSalaryRow(r)}
            title={!business && isSalaryRow(r) ? 'נמשך אוטומטית מ"משכורת לחשבון הבית" בתקציב העסקי' : undefined}
            placeholder="0"
            data-changed={String(r.amount ?? '') !== String(r._before?.amount ?? '')}
                  value={r.amount}
            onChange={e => updateRow(setter, i, { amount: e.target.value })}
          />
          <span className={styles.amountPreview} aria-hidden="true">{fmtExact(r.amount)}</span>
          </div>
        </div>
        {actualOf && (
          <div className={styles.itemActualBox}>
            <div className={styles.itemAmountBoxLabel}>בפועל</div>
            {editableActual ? (
              <input
                className={styles.itemAmountInput}
                type="number"
                inputMode="decimal"
                    onWheel={event => event.currentTarget.blur()}
                    onKeyDown={event => { if (event.key === 'ArrowUp' || event.key === 'ArrowDown') event.preventDefault(); }}
                min={lockedFor(r.name.trim())}
                aria-label="סכום בפועל"
                data-changed={rowActualEdits[r._key] !== undefined && String(rowActualEdits[r._key]) !== String((actualOf(r.name.trim(), r.amount) || ''))}
                    value={rowActualEdits[r._key] ?? (actualOf(r.name.trim(), r.amount) || '')}
                placeholder="0"
                onChange={e => { autoSaveRequested.current = e.target.value !== ''; setRowActualEdits(prev => ({ ...prev, [r._key]: e.target.value })); }}
              />
            ) : (
              <output className={styles.itemActualValue} aria-label={'הכנסה בפועל · ' + (r.name || 'מקור חדש')}>{fmt(actualOf(r.name.trim(), r.amount, i))}</output>
            )}
          </div>
        )}
      </>
    );

    return (
      <>
        {suggestions.length > 0 && (
          <div className={styles.chips}>
            {suggestions.filter(s => !list.some(r => sameCategory(r.name, s))).map(s => (
              <button type="button" key={s} className={styles.chip} onClick={() => pickSuggestion(setter, list, s)}>
                {getCategoryIcon(s)}{s}
              </button>
            ))}
          </div>
        )}
        <div className={compact ? styles.rowsGrid : styles.rows}>
          {list.map((r, i) => compact ? (
            <div className={styles.itemCard} key={r._key}>
              <div className={styles.itemCardHead}>
                <span className={styles.itemIcon} aria-hidden="true">{getCategoryIcon(r.name)}</span>
                <input
                  className={styles.itemName}
                  aria-label="שם"
                  readOnly={!business && isSalaryRow(r)}
                  placeholder={placeholder}
                  data-changed={String(r.name ?? '') !== String(r._before?.name ?? '')}
                    value={r.name}
                  onChange={e => updateRow(setter, i, { name: e.target.value })}
                />
                {!(!business && isSalaryRow(r)) && <DeleteButton title={`מחק · ${r.name || 'שורה'}`} onClick={() => removeRow(setter, i)} />}
              </div>
              <div className={styles.itemCardAmounts}>{dayBox(r, i)}{amounts(r, i)}</div>
              {setter === setIncomes && !business && data?.settings?.businessMode && !isSalaryRow(r) && <label className={styles.incomeHint}><input type="checkbox" checked={!!r.ofBusiness} onChange={e => updateRow(setter, i, { ofBusiness: e.target.checked })} /> הכסף מגיע מהעסק</label>}
              {actualOf && transactionDetails(r.name, true)}
            </div>
          ) : (
            <div className={styles.itemRow} key={r._key}>
              <span className={styles.itemIcon} aria-hidden="true">{getCategoryIcon(r.name)}</span>
              <input
                className={styles.itemName}
                aria-label="שם"
                placeholder={placeholder}
                data-changed={String(r.name ?? '') !== String(r._before?.name ?? '')}
                    value={r.name}
                onChange={e => updateRow(setter, i, { name: e.target.value })}
              />
              {dayBox(r, i)}
              {amounts(r, i)}
              <DeleteButton title={`מחק · ${r.name || 'שורה'}`} onClick={() => removeRow(setter, i)} />
            </div>
          ))}
        </div>
        <Button variant="ghost" onClick={() => addRow(setter)}>+ הוסף שורה</Button>
      </>
    );
  }

  return (
    <div ref={wizardRef} className={styles.wrap} onChangeCapture={event => { if (!saving && !event.target.closest('[data-budget-transactions]')) setSaveStatus('dirty'); }}>
      <p className={styles.changeHint}>הנתונים בתקציב, כולל ההכנסות, נשמרים אוטומטית לאחר ההקלדה. שדות ששונו מסומנים עד לשמירה מוצלחת.</p>
      {monthKey >= currentKey && <p className={styles.changeHint}>שינוי כאן חל על {MONTH_NAMES[month]} {year} ועל חודשים שעוד לא בנית אחריו. חודשים קודמים וחודשים שכבר ערכת נשארים כמו ששמרת אותם.{monthKey === currentKey ? ' לתקציב של חודש הבא בלבד, עבור אליו בחצים למעלה.' : ''}</p>}
      {monthKey < currentKey && <p className={styles.changeHint}>זה חודש שעבר: שינוי כאן חל על {MONTH_NAMES[month]} {year} בלבד.</p>}

      <div className={styles.body}>
          {period == null && <div className={styles.viewPills} role="group" aria-label="תצוגת תקופה">
            <button type="button" aria-pressed={flowPeriod === 'month'} className={flowPeriod === 'month' ? styles.viewPillOn : styles.viewPill} onClick={() => setFlowPeriod('month')}>חודשי</button>
            <button type="button" aria-pressed={flowPeriod === 'year'} className={flowPeriod === 'year' ? styles.viewPillOn : styles.viewPill} onClick={() => setFlowPeriod('year')}>שנתי</button>
          </div>}
          {flowPeriod === 'long' && (
            <div className={styles.card}>
              <div className={styles.cardTitleRow}>
                <span className={styles.cardTitle}>תכנון ארוך טווח</span>
                <div className={styles.flowToggle} role="group" aria-label="מספר שנים">
                  {[1, 3, 5, 10].map(y => <button key={y} type="button" aria-pressed={years === y} className={years === y ? styles.flowToggleActive : ''} onClick={() => setYears(y)}>{y === 1 ? 'שנה' : `${y} שנים`}</button>)}
                </div>
              </div>
              <div className={styles.flowLine}><span>הכנסות מצטברות</span><span>{fmt(totalIncome * 12 * years)}</span></div>
              <div className={styles.flowLine}><span>הוצאות מצטברות</span><span>{fmt((totalFixed - plannedSavings + totalVar) * 12 * years)}</span></div>
              <div className={styles.flowLine}><span>נותר בחשבון</span><span className={left < 0 ? styles.negative : styles.positive}>{fmt(left * 12 * years)}</span></div>
              <div className={styles.flowLine}><span>חיסכון שנצבר</span><span className={styles.positive}>{fmt(plannedSavings * 12 * years)}</span></div>
              <div className={styles.summaryNote}>הקרנה לפי התכנון החודשי הנוכחי, ללא ריבית ושינויים לאורך זמן.</div>
            </div>
          )}
          {flowPeriod === 'avg' && (actionsHost ? createPortal(copyButton, actionsHost) : <div>{copyButton}</div>)}
          {flowPeriod === 'avg' && !avgSnap && <p className={styles.summaryNote}>החודש הממוצע מחושב כרגע מהתנועות. כדי לערוך אותו בנפרד מהתקציב, לחץ "העתק מתקציב".</p>}
          {flowPeriod !== 'avg' && <div className={styles.expGrid}>
            <div className={styles.card}>
              <div className={styles.cardTitleRow}>
                <span className={styles.cardTitle}>מאיפה מגיע הכסף?</span>
                <div className={styles.incomeTotals}><span>תכנון <bdi><Amount value={totalIncome} format={fmt} /></bdi></span><span>בפועל <bdi><Amount value={totalIncomeActual} format={fmt} /></bdi></span></div>
              </div>
              {rowList(incomes, setIncomes, 'שם מקור ההכנסה', [], (_name, _amount, index) => incomeActual.amounts[index], true)}
              <p className={styles.incomeHint}>הסכום בפועל מחושב מההכנסות שנרשמו בחודש הנבחר.</p>
              {!business && incomes.some(r => r.name === BUSINESS_SALARY) && <p className={styles.incomeHint}>"{BUSINESS_SALARY}" מתעדכנת אוטומטית מ"משכורת לחשבון הבית" בתקציב העסקי.</p>}
              {incomeActual.unmatched !== 0 && <p className={styles.incomeHint}>הכנסות בפועל ללא שיוך למקורות האלה: <bdi>{fmt(incomeActual.unmatched)}</bdi></p>}
            </div>
            <div className={styles.card}>
              <div className={styles.cardTitleRow}>
                <span className={styles.cardTitle}>חסכונות והשקעות</span>
                <span className={styles.cardTotal}><Amount value={listedSavings} format={fmt} /></span>
              </div>
              {tableList(fixed, setFixed, 'שם החיסכון', name => fixedActual[name] || 0, true, isSavingsRow, { savings: true })}
            </div>
          </div>}

          {flowPeriod !== 'avg' && <div className={styles.expGrid}>
            <div className={styles.card}>
              <div className={styles.cardTitleRow}>
                <span className={styles.cardTitle}>הוצאות חודשיות קבועות</span>
                <span className={styles.cardTotal}><Amount value={totalFixed - listedSavings} format={fmt} /></span>
              </div>
              {tableList(fixed, setFixed, 'שם ההוצאה הקבועה', name => fixedActual[name] || 0, true, r => !isSavingsRow(r))}
            </div>
            <div className={styles.card}>
              <div className={styles.cardTitleRow}>
                <span className={styles.cardTitle}>הוצאות חודשיות משתנות</span>
                <span className={styles.cardTotal}><Amount value={business ? sumAmounts(variable.filter(r => !isHomeRow(r))) : totalVar} format={fmt} /></span>
              </div>
              {tableList(variable, setVariable, 'שם הקטגוריה', name => variableActual[name] || 0, true, business ? r => !isHomeRow(r) : undefined)}
            </div>
            {business && <div className={styles.card}>
              <div className={styles.cardTitleRow}>
                <span className={styles.cardTitle}>הוצאות עסק מהחשבון של הבית</span>
                <span className={styles.cardTotal}><Amount value={sumAmounts(variable.filter(isHomeRow))} format={fmt} /></span>
              </div>
              {tableList(variable, setVariable, 'שם ההוצאה מחשבון הבית', name => variableActual[name] || 0, true, isHomeRow, {}, false)}
            </div>}
          </div>}

          <div className={styles.summarySection} style={flowPeriod === 'long' ? { display: 'none' } : undefined}>
            <div className={styles.sumGrid}>
              {summaryCards.map(c => (
                <div className={styles.sumCard} key={c.key}>
                  <div className={styles.sumTitle}>{c.title}</div>
                  <div className={styles.sumSub}>{c.sub}</div>
                  <div className={styles.summaryChart} role="img" aria-label={`${c.title}: הכנסות ${fmt(c.income)}, הוצאות ${fmt(c.expenses)}`}>
                    <Bar aria-hidden="true" data={chartDataOf(c.income, c.expenses)} plugins={[topLabels]} options={summaryChartOptions} />
                  </div>
                  <div className={styles.flowBox}>
                    <div className={styles.flowBoxHead}>
                      <span className={styles.flowBoxTitle}>תזרים</span>
                      <div className={styles.flowToggle} role="group" aria-label={`תקופה · ${c.title}`}>
                        <button type="button" aria-pressed={flowPeriod === 'month'} className={flowPeriod === 'month' ? styles.flowToggleActive : ''} onClick={() => setFlowPeriod('month')}>חודשי</button>
                        <button type="button" aria-pressed={flowPeriod === 'year'} className={flowPeriod === 'year' ? styles.flowToggleActive : ''} onClick={() => setFlowPeriod('year')}>שנתי</button>
                      </div>
                    </div>
                    {Math.round(c.savings) !== 0 && (
                      <>
                        <div className={styles.flowLine}>
                          <span>מה נכנס לחשבון בלי חיסכון</span>
                          <span className={c.flowNoSavings < 0 ? styles.negative : styles.positive}>{fmt(c.flowNoSavings)}</span>
                        </div>
                        <div className={styles.flowLine}>
                          <span>חיסכון והשקעות</span>
                          <span>{fmt(-c.savings)}</span>
                        </div>
                      </>
                    )}
                    <div className={styles.flowLine}>
                      <span>מה נכנס לחשבון</span>
                      <span className={c.flow < 0 ? styles.negative : styles.positive}>{fmt(c.flow)}</span>
                    </div>
                  </div>
                  {c.breakdown.items.length > 0 && (() => {
                    const shown = breakdownBy === 'category' && c.categories ? categoryBreakdown(c.categories, c.flow) : c.breakdown;
                    return (
                    <div className={styles.breakdownBlock}>
                      <div className={styles.flowBoxHead}>
                        <div className={styles.groupTitle}>לאן הולך הכסף</div>
                        {c.categories && (
                          <div className={styles.flowToggle} role="group" aria-label={`חלוקה · ${c.title}`}>
                            <button type="button" aria-pressed={breakdownBy === 'type'} className={breakdownBy === 'type' ? styles.flowToggleActive : ''} onClick={() => setBreakdownBy('type')}>לפי סוג</button>
                            <button type="button" aria-pressed={breakdownBy === 'category'} className={breakdownBy === 'category' ? styles.flowToggleActive : ''} onClick={() => setBreakdownBy('category')}>לפי קטגוריה</button>
                          </div>
                        )}
                      </div>
                      <div className={styles.stackBar}>
                        {shown.items.map(b => (
                          <div key={b.label} className={styles.stackSeg} style={{ width: (b.value / shown.total * 100) + '%', background: b.color }} title={`${b.label}: ${fmt(b.value)} (${Math.round(b.value / shown.total * 100)}%)`} />
                        ))}
                      </div>
                      <div className={styles.legend}>
                        {shown.items.map(b => (
                          <div className={styles.legendRow} key={b.label}>
                            <span className={styles.legendDot} style={{ background: b.color }} />
                            <span className={styles.legendLabel}>{b.label}</span>
                            <span className={styles.legendValue}>{fmt(b.value)}</span>
                            <span className={styles.pctChip}>{Math.round(b.value / shown.total * 100)}%</span>
                          </div>
                        ))}
                      </div>
                    </div>
                    );
                  })()}
                </div>
              ))}
            </div>

            {flowPeriod === 'avg' && avgSnap && <AvgMonthEditor snapshot={avgSnap} onChange={saveAvgRows} onReset={resetAvgMonth} />}
            <div className={styles.summaryNote}>{flowPeriod === 'avg' ? 'החודש הממוצע נשמר בנפרד ולא משנה את התקציב.' : 'השמירה תעדכן את התקציב, ההוצאות הקבועות ומקורות ההכנסה באפליקציה של הלקוח.'}</div>
          </div>
      </div>

      <div className={styles.saveStatus} data-status={saveStatus} role="status" aria-live="polite" aria-atomic="true" hidden={saveStatus === 'idle'}>
        {{invalid: saveProblem, dirty: 'יש שינויים שטרם נשמרו', saving: 'שומר את התקציב…', saved: 'התקציב נשמר בהצלחה', error: 'התקציב לא נשמר. השינויים עדיין בטופס — נסה לשמור שוב.'}[saveStatus]}
      </div>
      <div className={styles.footer}>
        <Button onClick={() => requestSave(saveStatus === 'error' && retryAutoSave.current)} disabled={saving}>{saving ? 'שומר…' : 'שמור ושלח ללקוח'}</Button>
      </div>
    </div>
  );
}
