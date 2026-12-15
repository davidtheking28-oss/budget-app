const FIRST_ANCHOR = '2026-11';

const round = value => Math.round(value * 100) / 100;

const monthIndex = key => { const [y, m] = key.split('-').map(Number); return y * 12 + m - 1; };

const keyAt = index => `${Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, '0')}`;


export function scheduledPayment(loan, key) {
  const keys = Object.keys(loan.schedule || {}).filter(k => k <= key).sort();
  return Number(keys.length ? loan.schedule[keys[keys.length - 1]] : loan.monthly) || 0;
}

export function loanAt(loan, key) {
  const asOf = String(loan?.asOf || '').slice(0, 7);
  const anchor = asOf > FIRST_ANCHOR ? asOf : FIRST_ANCHOR;
  const tracked = Number(loan?.remaining) > 0;
  let balance = tracked ? Number(loan.remaining) : null;
  if (key <= anchor) return { monthly: scheduledPayment(loan || {}, key), remaining: balance, ended: false };
  let monthly = 0, before = balance;
  for (let i = monthIndex(anchor) + 1; i <= monthIndex(key); i++) {
    const payment = scheduledPayment(loan, keyAt(i));
    if (!tracked) { monthly = payment; continue; }
    before = balance;
    const interest = balance * (Number(loan.rate) || 0) / 1200;
    monthly = balance > 0 ? round(Math.min(payment, balance + interest)) : 0;
    balance = round(Math.max(0, balance - Math.max(0, monthly - interest)));
    const held = loan.deferShown?.[keyAt(i)];
    if (held != null) balance = held;
  }
  return { monthly, remaining: balance, ended: tracked && before === 0 };
}

export function steadyPayment(loan, key) {
  const next = keyAt(monthIndex(key) + 1);
  return loan?.deferShown?.[key] != null ? loanAt(loan, next).monthly : loanAt(loan, key).monthly;
}

export function loanMoneyPatch(prior, form, todayISO) {
  const monthly = Math.max(0, Number(form.monthly) || 0);
  const remaining = form.remaining === '' || form.remaining == null ? null : Math.max(0, Number(form.remaining) || 0);
  if (!prior) return { monthly, remaining, asOf: form.asOf || todayISO };
  const current = todayISO.slice(0, 7);
  const shown = loanAt(prior, current);
  const shownRemaining = shown.remaining ?? (prior.remaining == null || prior.remaining === '' ? null : Number(prior.remaining));
  const asOfChanged = (form.asOf || '') !== (prior.asOf || '');
  const rated = (Number(form.rate) || 0) !== (Number(prior.rate) || 0) && remaining > 0;
  if (remaining === shownRemaining && !asOfChanged && !rated) {
    return monthly === scheduledPayment(prior, current) ? {} : scheduleLoanMonthly(prior, current, monthly);
  }
  const later = Object.fromEntries(Object.entries(prior.schedule || {}).filter(([key]) => key > current));
  return { monthly, remaining, asOf: asOfChanged && form.asOf ? form.asOf : todayISO, schedule: later, ...(prior.deferShown ? { deferShown: {} } : {}) };
}

export function loanPayment(remaining, rate, months) {
  const balance = Number(remaining) || 0, count = parseInt(months, 10);
  if (!(balance > 0) || !(count > 0)) return 0;
  const r = (Number(rate) || 0) / 1200;
  return Math.ceil((r > 0 ? balance * r / (1 - (1 + r) ** -count) : balance / count) * 100) / 100;
}

function releaseDeferral(prior, key, patch) {
  const held = prior?.deferShown;
  if (!held || patch.deferShown || patch.schedule === undefined) return patch;
  const rest = Object.fromEntries(Object.entries(held).filter(([k]) => k < key || (k === key && !(Number(patch.schedule[key]) > 0))));
  return Object.keys(rest).length === Object.keys(held).length ? patch : { ...patch, deferShown: rest };
}

export function loanEditPatch(prior, form, monthKey, todayISO) {
  return releaseDeferral(prior, monthKey, editPatch(prior, form, monthKey, todayISO));
}

function editPatch(prior, form, monthKey, todayISO) {
  if (monthKey <= todayISO.slice(0, 7)) return loanMoneyPatch(prior, form, todayISO);
  const monthly = Math.max(0, Number(form.monthly) || 0);
  if (!prior) return { ...loanMoneyPatch(null, form, todayISO), monthly: 0, schedule: { [monthKey]: monthly } };
  return monthly === scheduledPayment(prior, monthKey) ? {} : { schedule: { ...prior.schedule, [monthKey]: monthly } };
}

export function scheduleLoanMonthly(loan, key, amount) {
  return { schedule: { ...loan.schedule, [key]: amount } };
}

export function deferLoanPatch(loan, key) {
  const payment = scheduledPayment(loan, key);
  if (!(payment > 0)) return null;
  const next = keyAt(monthIndex(key) + 1);
  const schedule = { ...loan.schedule, [key]: 0 };
  if (Object.hasOwn(schedule, next)) {
    const planned = Number(schedule[next]) || 0;
    const after = keyAt(monthIndex(key) + 2);
    if (!Object.hasOwn(schedule, after)) schedule[after] = planned;
    schedule[next] = planned + payment;
  } else schedule[next] = payment;
  const prev = keyAt(monthIndex(key) - 1);
  let shown = loan.deferShown?.[prev] != null ? loanAt(loan, prev).remaining : loanAt(loan, key).remaining;
  if (shown === 0) shown = loanAt(loan, prev).remaining;
  return { schedule, deferShown: { ...loan.deferShown, [key]: shown ?? 0 } };
}
