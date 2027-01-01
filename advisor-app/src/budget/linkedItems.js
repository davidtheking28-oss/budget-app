import { currentInstallments, isLoanEnded, loansNow } from './monthUtils.js';

const named = (rows, amount) => (rows || []).map(row => ({ name: row.name || 'ללא שם', amount: Number(amount(row)) || 0 })).filter(row => row.amount > 0);

export function linkedItems(data, source) {
  if (source === 'subscriptions') return named((data?.subscriptions || []).filter(row => row.active), row => row.cycle === 'annual' ? row.amount / 12 : row.cycle === 'weekly' ? row.amount * 52 / 12 : row.amount);
  if (source === 'insurances') return named((data?.insurances || []).filter(row => !row.closed), row => row.monthly);
  if (source === 'loans') return named(loansNow((data?.loans || []).filter(row => !row.closed && !row.hidden && !isLoanEnded(row))), row => row.monthly);
  if (source === 'payments') return named((data?.payments || []).filter(row => !row.closed && !row.hidden && Number(row.total) > 0 && currentInstallments(row, Number(row.total)) < Number(row.total)), row => row.amount);
  if (source === 'education') return named(data?.education, row => row.monthly);
  if (source === 'annualExpenses') return named(data?.annualExpenses, row => row.annual / 12);
  return [];
}
