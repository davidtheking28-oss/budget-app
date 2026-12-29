const decode = bytes => new TextDecoder().decode(bytes);
const unescapeXml = s => s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[\da-f]+);/gi, (_, e) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[e] ?? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))));
const textIn = xml => unescapeXml([...xml.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([^<]*)<\/(?:\w+:)?t>/g)].map(m => m[1]).join(''));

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
  return async name => {
    const file = files[name];
    if (!file) return '';
    if (!file.packed) return decode(file.bytes);
    return new Response(new Blob([file.bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  };
}

export async function readXlsx(buffer) {
  const read = await unzip(buffer);
  const shared = [...(await read('xl/sharedStrings.xml')).matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g)].map(m => textIn(m[1]));
  const rows = [];
  for (let n = 1; n <= 30; n++) {
    const xml = await read(`xl/worksheets/sheet${n}.xml`);
    if (!xml) break;
    for (const [, body] of xml.matchAll(/<(?:\w+:)?row[^>]*>([\s\S]*?)<\/(?:\w+:)?row>/g)) {
      const row = {};
      for (const [, attrs, inner] of body.matchAll(/<(?:\w+:)?c((?:\s[^>]*?)?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
        const column = /\sr="([A-Z]+)\d+"/.exec(attrs)?.[1];
        const type = /\st="(\w+)"/.exec(attrs)?.[1];
        const value = /<(?:\w+:)?v[^>]*>([^<]*)</.exec(inner || '')?.[1];
        if (!column) continue;
        const cell = type === 'inlineStr' ? textIn(inner) : type === 's' ? shared[value] : type === 'str' ? unescapeXml(value || '') : value === undefined ? '' : Number(value);
        if (cell !== '' && cell !== undefined) row[column] = cell;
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
  billing: /^(תאריך|מועד) (ה)?חיוב/
};

function isoDay(value) {
  if (typeof value === 'number') return value > 30000 && value < 80000 ? new Date(Math.round((value - 25569) * 86400000)).toISOString().slice(0, 10) : null;
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(String(value || '').trim());
  return m ? `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
}

function number(value) {
  if (typeof value === 'number') return value;
  const text = String(value ?? '').replace(/[₪,\s\u200e\u200f]/g, '');
  return /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : null;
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
  const transactions = [];
  let columns = null;
  for (const row of rows) {
    const header = headerOf(row);
    if (header) { columns = header; continue; }
    const date = columns && isoDay(row[columns.date]);
    if (!date || !row[columns.desc]) continue;
    const charge = number(row[columns.charge]);
    const deal = number(row[columns.deal]);
    const parts = /(\d+)\s*(?:מתוך|מ-|מ־|מ)\s*(\d+)/.exec(`${row[columns.kind] || ''} ${row[columns.notes] || ''}`);
    const signed = charge ?? (deal !== null && parts && Number(parts[2]) > 1 ? Math.round(deal / Number(parts[2]) * 100) / 100 : deal);
    if (!signed) continue;
    const billing = isoDay(row[columns.billing]);
    transactions.push({
      date, desc: String(row[columns.desc]).trim(), amount: Math.abs(signed), type: signed < 0 ? 'income' : 'expense', refund: signed < 0,
      branch: String(row[columns.branch] || ''), category: null, month: (billing || date).slice(0, 7)
    });
  }
  return transactions.length ? { document_type: 'card', transactions } : null;
}
