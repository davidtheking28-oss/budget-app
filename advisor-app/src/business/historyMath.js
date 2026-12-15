import { loanAt } from '../budget/loanMath.js';

const TABLE_LABELS = { advisor_client_deals: 'עסקה ותהליך', advisor_notes: 'הערה', advisor_meetings: 'פגישה', advisor_tasks: 'משימה' };
const RESTORE_SKIP = ['id', 'advisor_id', 'client_id', 'updated_at', 'created_at', 'business', 'last_upload_error', 'last_upload_at'];

export const tableLabel = table => TABLE_LABELS[table] || 'רשומה';

export const opLabel = op => (op === 'DELETE' ? 'נמחק' : 'עודכן');

export function activeLoans(loans) {
  return (Array.isArray(loans) ? loans : []).filter(loan => loan && !loan.closed && !loan.hidden);
}

export function monthKeyOf(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function loanInMonth(loan, key) {
  if (!key) return { monthly: Number(loan.monthly) || 0, remaining: loan.remaining };
  const at = loanAt(loan, key);
  return { monthly: at.monthly, remaining: at.remaining ?? loan.remaining };
}

export function loansTotal(loans, key) {
  return activeLoans(loans).reduce((sum, loan) => sum + (loanInMonth(loan, key).monthly || 0), 0);
}

export function restorePayload(row) {
  return Object.fromEntries(Object.entries(row || {}).filter(([key]) => !RESTORE_SKIP.includes(key)));
}

export function formatWhen(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' });
}
