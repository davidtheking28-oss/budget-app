import { fixDirections } from './statementCheck.js';
import { applyCategory, pickCategory } from './pickCategory.js';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const KINDS = { bank: 'bank', credit: 'card' };

const hasBalances = r => (r.day_balances || []).length > 0 || (r.transactions || []).some(t => typeof t.balance === 'number');

export function classifier(business, choices) {
  return t => applyCategory(t, pickCategory(t, t.type, business, t.doc, choices));
}

export function rowsOfFile(item, pages, business, choices, saved = new Set()) {
  const all = [...pages.values()];
  const doc = all.find(r => r.document_type)?.document_type || (all.some(hasBalances) ? 'bank' : KINDS[item.docKind]);
  const month = r => (MONTH.test(r.statement_month || '') ? r.statement_month : null);
  const billed = all.map(month).find(Boolean);
  const out = { rows: [], undated: 0, outside: 0 };
  for (const [index, r] of pages) {
    if (saved.has(index)) continue;
    const dayBalances = Object.fromEntries((r.day_balances || []).map(d => [d.date, d.balance]));
    for (const t of (doc === 'bank' ? fixDirections(r.transactions || []) : r.transactions || [])) {
      const date = DAY.test(t.date || '') ? t.date : null;
      const sourceMonth = item.monthTag !== 'auto'
        ? item.monthTag
        : t.month || (doc !== 'bank' && (month(r) || billed)) || date?.slice(0, 7) || month(r) || billed;
      if (!sourceMonth) { out.undated++; continue; }
      if (item.months && doc === 'bank' && !item.months.includes(sourceMonth)) { out.outside++; continue; }
      const refund = t.refund && doc !== 'bank';
      const type = t.type === 'income' && !refund ? 'income' : 'expense';
      out.rows.push(applyCategory({
        date,
        desc: refund ? 'זיכוי · ' + (t.desc || '') : t.desc || '',
        amount: refund ? -Math.abs(t.amount) : t.amount,
        type,
        source_month: sourceMonth,
        ...(doc ? { doc } : {}),
        ...(typeof t.balance === 'number' ? { balance: t.balance } : {}),
        ...(typeof dayBalances[date] === 'number' ? { day_balance: dayBalances[date] } : {}),
        ...(t.verified ? { verified: true } : {}),
        ...(r.exact ? { exact: true } : {}),
        ...(t.section !== undefined ? { section: t.section } : {}),
        file: item.id,
        page: index
      }, pickCategory(t.refund ? { ...t, category: null } : t, type, business, doc, choices)));
    }
  }
  return out;
}
