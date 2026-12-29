const DATE = /^(\d{1,2})[/.](\d{1,2})[/.](\d{2}|\d{4})$/;
const LATIN = /^[A-Za-z0-9&*.'/-]*[A-Za-z][A-Za-z0-9&*.'/-]*$/;

function isoDate(text) {
  const m = DATE.exec(text);
  return m ? `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
}

function toAmount(text) {
  const clean = text.replace(/[₪\s,]/g, '');
  if (!/^-?\d+(\.\d+)?-?$/.test(clean)) return null;
  return parseFloat(clean.replace(/-/g, '')) * (clean.includes('-') ? -1 : 1);
}

export function linesOf(items) {
  const lines = [];
  for (const item of items) {
    if (!item.str?.trim()) continue;
    const y = item.transform[5];
    let line = lines.find(l => Math.abs(l.y - y) <= 2);
    if (!line) lines.push(line = { y, items: [] });
    line.items.push({ x: item.transform[4], right: item.transform[4] + item.width, str: item.str.trim() });
  }
  return lines.sort((a, b) => b.y - a.y).map(l => l.items.sort((a, b) => b.right - a.right));
}

function textOf(items) {
  const ordered = [];
  let latinAt = -1;
  for (const item of items) {
    if (LATIN.test(item.str)) {
      if (latinAt < 0) latinAt = ordered.length;
      ordered.splice(latinAt, 0, item);
    } else {
      latinAt = -1;
      ordered.push(item);
    }
  }
  return ordered.reduce((out, item, i) => {
    const prev = ordered[i - 1];
    const gap = prev ? Math.max(prev.x - item.right, item.x - prev.right) : 0;
    return out + (prev && gap > 1 ? ' ' : '') + item.str;
  }, '');
}

function columnsOf(line) {
  const has = word => line.some(i => i.str === word);
  if (!has('תאריך') || !has('שם') || !has('סכום')) return null;
  const columns = [];
  for (const { str, right } of line) {
    if (['תאריך', 'שם', 'ענף', 'סכום', 'פירוט', 'כרטיס', 'סוג', 'שער'].includes(str)) columns.push({ name: str, right });
  }
  const amounts = columns.filter(c => c.name === 'סכום');
  amounts.at(-1).name = 'חיוב';
  return columns;
}

function cellsOf(line, columns) {
  const cells = {};
  for (const item of line) {
    const column = columns.filter(c => c.right >= item.right - 4).at(-1);
    if (column) (cells[column.name] ||= []).push(item);
  }
  return cells;
}

export function parseCardLines(lines) {
  const transactions = [];
  let columns = null;
  let section = [];
  let billed = null;
  for (const line of lines) {
    const header = columnsOf(line);
    if (header) { columns = header; continue; }
    if (!columns) continue;
    const text = line.map(i => i.str).join(' ');
    if (/^סה["״]כ/.test(text)) {
      const total = toAmount(line.at(-1).str);
      const day = line.map(i => isoDate(i.str)).find(Boolean);
      if (total === null || !day || !section.length) return null;
      if (Math.abs(section.reduce((sum, t) => sum + t.signed, 0) - total) > 0.005) return null;
      transactions.push(...section.map(t => ({ ...t, month: day.slice(0, 7) })));
      billed ||= day.slice(0, 7);
      section = [];
      continue;
    }
    const date = isoDate(line[0].str);
    if (!date) continue;
    const cells = cellsOf(line, columns);
    const signed = cells['חיוב'] ? toAmount(textOf(cells['חיוב'])) : null;
    if (signed === null || !cells['שם']) return null;
    section.push({ date, desc: textOf(cells['שם']), signed, branch: cells['ענף'] ? textOf(cells['ענף']) : '', note: cells['פירוט'] ? textOf(cells['פירוט']) : '' });
  }
  if (section.length || !transactions.length) return null;
  return {
    document_type: 'card',
    statement_month: billed,
    transactions: transactions.filter(t => t.signed !== 0).map(({ signed, month, ...t }) => ({ ...t, month, amount: Math.abs(signed), type: signed < 0 ? 'income' : 'expense', refund: signed < 0, verified: true, category: null }))
  };
}
