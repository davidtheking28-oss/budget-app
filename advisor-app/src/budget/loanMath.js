const FIRST_ANCHOR = '2026-11';

const round = value => Math.round(value * 100) / 100;

const monthIndex = key => { const [y, m] = key.split('-').map(Number); return y * 12 + m - 1; };

const keyAt = index => `${Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, '0')}`;

const todayKey = today => keyAt(today.getFullYear() * 12 + today.getMonth());

function scheduled(loan, key) {
  const keys = Object.keys(loan.schedule || {}).filter(k => k <= key).sort();
  return Number(keys.length ? loan.schedule[keys[keys.length - 1]] : loan.monthly) || 0;
}

export function loanAt(loan, key) {
  const asOf = String(loan?.asOf || '').slice(0, 7);
  const anchor = asOf > FIRST_ANCHOR ? asOf : FIRST_ANCHOR;
  const tracked = Number(loan?.remaining) > 0;
  let balance = tracked ? Number(loan.remaining) : null;
  if (key <= anchor) return { monthly: scheduled(loan || {}, key), remaining: balance, ended: false };
  let monthly = 0, before = balance;
  for (let i = monthIndex(anchor) + 1; i <= monthIndex(key); i++) {
    const payment = scheduled(loan, keyAt(i));
    if (!tracked) { monthly = payment; continue; }
    before = balance;
    const interest = balance * (Number(loan.rate) || 0) / 1200;
    monthly = balance > 0 ? round(Math.min(payment, balance + interest)) : 0;
    balance = round(Math.max(0, balance - Math.max(0, monthly - interest)));
  }
  return { monthly, remaining: balance, ended: tracked && before === 0 };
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
    if (monthly === shown.monthly) return {};
    const [y, m, d] = todayISO.split('-').map(Number);
    return scheduleLoanMonthly(prior, current, monthly, new Date(y, m - 1, d));
  }
  const later = Object.fromEntries(Object.entries(prior.schedule || {}).filter(([key]) => key > current));
  return { monthly, remaining, asOf: asOfChanged && form.asOf ? form.asOf : todayISO, schedule: later };
}

export function loanEditPatch(prior, form, monthKey, todayISO) {
  if (monthKey <= todayISO.slice(0, 7)) return loanMoneyPatch(prior, form, todayISO);
  const monthly = Math.max(0, Number(form.monthly) || 0);
  if (!prior) return { ...loanMoneyPatch(null, form, todayISO), monthly: 0, schedule: { [monthKey]: monthly } };
  return monthly === loanAt(prior, monthKey).monthly ? {} : { schedule: { ...prior.schedule, [monthKey]: monthly } };
}

export function scheduleLoanMonthly(loan, key, amount, today = new Date()) {
  const current = todayKey(today);
  if (key > current) return { schedule: { ...loan.schedule, [key]: amount } };
  const later = Object.fromEntries(Object.entries(loan.schedule || {}).filter(([k]) => k > current));
  const { remaining } = loanAt({ ...loan, schedule: { ...loan.schedule, [current]: amount } }, current);
  if (remaining === 0) return { schedule: { ...loan.schedule, [current]: amount } };
  const date = `${current}-${String(today.getDate()).padStart(2, '0')}`;
  return { monthly: amount, ...(remaining === null ? {} : { remaining, asOf: date }), schedule: later };
}
