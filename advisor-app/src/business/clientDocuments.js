export const DOC_KINDS = [
  { key: 'bank', label: 'עו"ש' },
  { key: 'credit', label: 'אשראי' }
];

const MONTHS_HE = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];

export const DOCS_CUTOFF = '2026-11-16';

export function docsRequired(link) {
  return !!(link && link.requested_by_client && !link.docs_waived && String(link.created_at || '') >= DOCS_CUTOFF);
}

export function docsMonths(startIso) {
  const start = new Date(startIso);
  const lastDay = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
  const end = start.getDate() > lastDay - 3 ? 1 : 0;
  const out = [];
  for (let i = 3; i >= 1; i--) {
    const d = new Date(start.getFullYear(), start.getMonth() - i + end, 1);
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`);
  }
  return out;
}

export function docsMonthLabel(month) {
  const [year, m] = month.split('-');
  return `${MONTHS_HE[Number(m) - 1]} ${year}`;
}

export async function loadDocumentRows(db, clientIds) {
  const rows = [];
  for (;;) {
    const { data, error } = await db.from('client_documents').select('client_id, kind, period_month').in('client_id', clientIds).is('removed_at', null).order('id').range(rows.length, rows.length + 999);
    if (error) return null;
    rows.push(...(data || []));
    if (!data || data.length < 1000) return rows;
  }
}

export function docsMissing(rows, months) {
  const missing = [];
  for (const { key } of DOC_KINDS) {
    for (const month of months) {
      if (!rows.some(r => r.kind === key && r.period_month === month)) missing.push(`${key}|${month}`);
    }
  }
  return missing;
}
