const amountOf = row => parseFloat(row.amount) || 0;

export function avgMonthFromPlan(incomes, fixed, variable, from, now = new Date()) {
  const pick = (kind, rows) => rows.filter(row => row.name?.trim() && amountOf(row) > 0)
    .map(row => ({ kind, name: row.name.trim(), amount: amountOf(row), ...(row.savings ? { savings: true } : {}) }));
  return { from, copiedAt: now.toISOString(), rows: [...pick('income', incomes), ...pick('fixed', fixed), ...pick('variable', variable)] };
}

export function avgMonthTotals(snapshot) {
  const sum = test => snapshot.rows.filter(test).reduce((total, row) => total + (Number(row.amount) || 0), 0);
  const income = sum(row => row.kind === 'income');
  const fixed = sum(row => row.kind === 'fixed');
  const variable = sum(row => row.kind === 'variable');
  return { income, fixed, variable, savings: sum(row => row.kind === 'fixed' && row.savings), flow: income - fixed - variable };
}

export function avgMonthFor(settings, key) {
  const snap = settings?.avgMonths?.[key];
  return snap?.rows ? snap : null;
}

export const withAvgMonth = (settings, key, snapshot) => ({ ...(settings?.avgMonths || {}), [key]: snapshot });
