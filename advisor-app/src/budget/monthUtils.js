import { loanAt } from './loanMath.js';

export const MONTH_NAMES = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];

export function mk(y, m) {
  return y + '-' + String(m + 1).padStart(2, '0');
}

export function localISODate(d) {
  d = d || new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

const dateFmt = new Intl.DateTimeFormat('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric' });

export function formatDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return iso;
  return dateFmt.format(new Date(y, m - 1, d));
}

const dateTimeFmt = new Intl.DateTimeFormat('he-IL', {
  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
});

export function formatDateTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return dateTimeFmt.format(d);
}

const isLegacyInsurance = t => t.type === 'expense' && t.cat === 'בריאות' && (t.recurring || (t.date || '') < '2027-01-01') && /^ביטוח/.test((t.desc || '').trim());

export function getMonthTx(transactions, y, m) {
  const prefix = mk(y, m);
  const inMonth = (transactions || []).filter(t => t.date && t.date.startsWith(prefix));
  const hasStandingInsurance = inMonth.some(t => t.fx && t.type === 'expense' && t.cat === 'ביטוחים' && parseFloat(t.amount) > 0);
  return inMonth
    .filter(t => !(hasStandingInsurance && isLegacyInsurance(t)))
    .map(t => (isLegacyInsurance(t) ? { ...t, cat: 'ביטוחים' } : t));
}

export function addMonths(y, m, delta) {
  const d = new Date(y, m + delta, 1);
  return { year: d.getFullYear(), month: d.getMonth() };
}

function monthsElapsed(fromKey, toKey) {
  const [fy, fm] = fromKey.split('-').map(Number);
  const [ty, tm] = toKey.split('-').map(Number);
  return (ty - fy) * 12 + (tm - fm);
}

const thisMonth = () => { const now = new Date(); return mk(now.getFullYear(), now.getMonth()); };

export function loanMonthsLeft(l, key = thisMonth()) {
  const n = parseInt(l?.monthsLeft, 10);
  if (!(n > 0)) return null;
  if (!l.monthsLeftAnchor) return n;
  const paused = Object.keys(l.deferShown || {}).filter(d => d >= l.monthsLeftAnchor && d < key).length;
  return Math.max(0, n - monthsElapsed(l.monthsLeftAnchor, key) + paused);
}

export function isLoanEnded(l, key = thisMonth()) {
  const at = loanAt(l, key);
  return at.remaining === null ? loanMonthsLeft(l, key) === 0 : at.ended;
}

export function loansNow(loans, key = thisMonth()) {
  return (loans || []).map(loan => {
    const { monthly, remaining } = loanAt(loan, key);
    return { ...loan, monthly, ...(remaining === null ? {} : { remaining }) };
  });
}

export function currentInstallments(p, total, key = thisMonth()) {
  const base = parseFloat(p.current) || 0;
  if (!p.currentAnchor) return base;
  return Math.max(0, Math.min(total, base + monthsElapsed(p.currentAnchor, key)));
}
