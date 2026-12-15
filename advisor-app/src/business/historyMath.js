const TABLE_LABELS = { advisor_client_deals: 'עסקה ותהליך', advisor_notes: 'הערה', advisor_meetings: 'פגישה', advisor_tasks: 'משימה' };
const RESTORE_SKIP = ['id', 'advisor_id', 'client_id', 'updated_at', 'created_at', 'business', 'last_upload_error', 'last_upload_at'];

export const tableLabel = table => TABLE_LABELS[table] || 'רשומה';

export const opLabel = op => (op === 'DELETE' ? 'נמחק' : 'עודכן');

export function activeLoans(loans) {
  return (Array.isArray(loans) ? loans : []).filter(loan => loan && !loan.closed && !loan.hidden);
}

export function loansTotal(loans) {
  return activeLoans(loans).reduce((sum, loan) => sum + (Number(loan.monthly) || 0), 0);
}

export function restorePayload(row) {
  return Object.fromEntries(Object.entries(row || {}).filter(([key]) => !RESTORE_SKIP.includes(key)));
}

export function formatWhen(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' });
}
