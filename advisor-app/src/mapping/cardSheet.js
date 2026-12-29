const MAX_UNPACKED = 40_000_000;
const decode = bytes => new TextDecoder().decode(bytes);
const unescapeXml = s => s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[\da-f]+);/gi, (_, e) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[e] ?? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))));
const textIn = xml => unescapeXml([...xml.matchAll(/<(?:\w+:)?t(?:\s[^<>]*)?>([^<]*)<\/(?:\w+:)?t>/g)].map(m => m[1]).join(''));

async function unzip(buffer) {
  const view = new DataView(buffer);
  let end = buffer.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a zip');
  const files = {};
  let at = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n > 0; n--) {
    const [nameLength, extra, comment] = [28, 30, 32].map(o => view.getUint16(at + o, true));
    const name = decode(new Uint8Array(buffer, at + 46, nameLength));
    const local = view.getUint32(at + 42, true);
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    files[name] = { packed: view.getUint16(at + 10, true) === 8, bytes: new Uint8Array(buffer, start, view.getUint32(at + 20, true)) };
    at += 46 + nameLength + extra + comment;
  }
  let unpacked = 0;
  return async name => {
    const file = files[name];
    if (!file) return '';
    if (!file.packed) return decode(file.bytes);
    const reader = new Blob([file.bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const decoder = new TextDecoder();
    let text = '';
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      unpacked += part.value.length;
      if (unpacked > MAX_UNPACKED) throw new Error('קובץ האקסל גדול מדי לקריאה.');
      text += decoder.decode(part.value, { stream: true });
    }
    return text + decoder.decode();
  };
}

export async function readXlsx(buffer) {
  const read = await unzip(buffer);
  const pieces = (xml, tag) => xml.split(new RegExp(`<(?:\\w+:)?${tag}(?=[\\s>/])`)).slice(1);
  const shared = pieces(await read('xl/sharedStrings.xml'), 'si').map(textIn);
  const rows = [];
  for (let n = 1; n <= 30; n++) {
    const xml = await read(`xl/worksheets/sheet${n}.xml`);
    if (!xml) break;
    for (const body of pieces(xml, 'row')) {
      const row = {};
      for (const cell of pieces(body, 'c')) {
        const open = cell.indexOf('>');
        const attrs = cell.slice(0, open);
        const column = /\sr="([A-Z]+)\d+"/.exec(attrs)?.[1];
        if (!column || attrs.endsWith('/')) continue;
        const type = /\st="(\w+)"/.exec(attrs)?.[1];
        const inner = cell.slice(open + 1).split(/<\/(?:\w+:)?c>/, 1)[0];
        const value = /<(?:\w+:)?v(?:\s[^<>]*)?>([^<]*)</.exec(inner)?.[1];
        const content = type === 'inlineStr' ? textIn(inner) : type === 's' ? shared[value] : type === 'str' ? unescapeXml(value || '') : value === undefined ? '' : Number(value);
        if (content !== '' && content !== undefined) row[column] = content;
      }
      rows.push(row);
    }
    rows.push({});
  }
  return rows;
}

const HEADERS = {
  date: /^תאריך (ה)?(עסקה|רכישה)/,
  desc: /^שם (ה)?בית (ה)?עסק/,
  charge: /^סכום (ה)?חיוב/,
  deal: /^סכום (ה)?עסקה/,
  branch: /^(ענף|קטגוריה)/,
  kind: /^סוג (ה)?עסקה/,
  notes: /^(הערות|פירוט נוסף)/,
  billing: /^(תאריך|מועד) (ה)?חיוב/,
  currency: /^מטבע (ה)?חיוב/,
  dealCurrency: /^מטבע (ה)?(עסקה|מקור)/,
  card: /4 ספרות|^(מספר |מס' )?(ה)?כרטיס/
};

export function isoDay(value) {
  if (typeof value === 'number') return value > 30000 && value < 80000 ? new Date(Math.round((value - 25569) * 86400000)).toISOString().slice(0, 10) : null;
  const text = String(value || '').replace(/[\u200e\u200f]/g, '').trim().replace(/[ T]\d{1,2}:\d{2}(:\d{2})?$/, '');
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  const local = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(text);
  if (!iso && !local) return null;
  const [y, m, d] = iso ? iso.slice(1) : [local[3].length === 2 ? '20' + local[3] : local[3], local[2].padStart(2, '0'), local[1].padStart(2, '0')];
  return Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31 ? `${y}-${m}-${d}` : null;
}

function number(value) {
  if (typeof value === 'number') return value;
  const text = String(value ?? '').replace(/₪|ש["״]ח|[,\s\u200e\u200f]/g, '').replace(/\u2212/g, '-').replace(/^(\d.*)-$/, '-$1');
  return /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : null;
}

const isShekel = text => !text || /₪|ש.?ח|שקל|ils|nis/i.test(text);
const isTotal = row => Object.values(row).some(v => /^סה["״']*כ/.test(String(v).trim()));

function chargeMonth(rows) {
  let month = null;
  for (const row of rows) {
    const text = Object.values(row).join(' ');
    if (!/חיוב(?!ים)/.test(text)) continue;
    for (const [day] of text.matchAll(/\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}/g)) month = isoDay(day)?.slice(0, 7) || month;
  }
  return month;
}

function headerOf(row) {
  const columns = {};
  for (const [column, value] of Object.entries(row)) {
    const text = String(value).replace(/\s+/g, ' ').trim();
    for (const [name, pattern] of Object.entries(HEADERS)) if (!columns[name] && pattern.test(text)) columns[name] = column;
  }
  return columns.date && columns.desc && (columns.charge || columns.deal) ? columns : null;
}

export function parseCardRows(rows) {
  const sections = [];
  let heading = [];
  let skipped = 0;
  for (const row of rows) {
    const columns = headerOf(row);
    if (columns) { sections.push({ columns, month: chargeMonth(heading), list: [], total: null }); heading = []; continue; }
    const section = sections.at(-1);
    if (!section) { heading.push(row); continue; }
    const cell = name => row[section.columns[name]];
    const charge = number(cell('charge'));
    if (isTotal(row)) {
      section.month ||= chargeMonth([row]);
      if (charge !== null) section.total = (section.total ?? 0) + charge;
      continue;
    }
    const deal = number(cell('deal'));
    const date = isoDay(cell('date'));
    if (!date || !cell('desc')) {
      if (cell('date') && cell('desc') && (charge || deal)) skipped++;
      else heading.push(row);
      continue;
    }
    const parts = /(\d+)\s*(?:מתוך|מ-|מ־|מ)\s*(\d+)/.exec(`${cell('kind') || ''} ${cell('notes') || ''}`);
    const pending = cell('charge') === undefined && isShekel(cell('dealCurrency'));
    const signed = charge !== null ? (isShekel(cell('currency')) ? charge : null)
      : pending && deal !== null && parts && Number(parts[2]) > 1 ? Math.round(deal / Number(parts[2]) * 100) / 100
        : pending ? deal : null;
    if (signed === null) { skipped++; continue; }
    if (!signed) continue;
    section.list.push({
      date, desc: String(cell('desc')).trim(), amount: Math.abs(signed), type: signed < 0 ? 'income' : 'expense', refund: signed < 0,
      branch: String(cell('branch') || ''), category: null, month: isoDay(cell('billing'))?.slice(0, 7) || null, section: `${sections.length - 1}/${cell('card') ?? ''}`
    });
  }
  let offTotal = false;
  const transactions = sections.flatMap(({ list, month, total }) => {
    const sum = list.reduce((all, t) => all + (t.refund ? -t.amount : t.amount), 0);
    const matches = total !== null && Math.abs(sum - total) < 0.01;
    if (total !== null && !matches) offTotal = true;
    return list.map(t => ({ ...t, month: t.month || month, ...(matches ? { verified: true } : {}) }));
  });
  if (!transactions.length && !skipped) return null;
  const open = transactions.filter(t => !t.month);
  const needsMonth = new Set(open.map(t => t.date.slice(0, 7))).size > 1;
  if (!needsMonth) for (const t of open) t.month = t.date.slice(0, 7);
  return { document_type: 'card', transactions, skipped, offTotal, needsMonth };
}
