import { describe, it, expect } from 'vitest';
import { Buffer } from 'node:buffer';
import { deflateRawSync } from 'node:zlib';
import { parseCardRows, readXlsx } from './cardSheet.js';

const HEAD = { A: 'תאריך\nעסקה', B: 'שם בית עסק', C: 'סכום\nעסקה', D: 'סכום\nחיוב', E: 'סוג\nעסקה', F: 'ענף', G: 'הערות' };
const rows = (...list) => parseCardRows([{ A: 'פירוט עסקאות' }, HEAD, ...list])?.transactions;

function zip(files) {
  const parts = [], directory = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = deflateRawSync(Buffer.from(text)), label = Buffer.from(name);
    const local = Buffer.alloc(30), central = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(data.length, 18); local.writeUInt16LE(label.length, 26);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10); central.writeUInt32LE(data.length, 20); central.writeUInt16LE(label.length, 28); central.writeUInt32LE(offset, 42);
    parts.push(local, label, data); directory.push(central, label);
    offset += 30 + label.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(offset, 16);
  const all = Buffer.concat([...parts, ...directory, end]);
  return all.buffer.slice(all.byteOffset, all.byteOffset + all.length);
}

describe('card statement spreadsheet', () => {
  it('reads date, merchant, branch and the charged amount', () => {
    expect(rows({ A: 46355, B: 'חנות לדוגמה', C: 300, D: 100, F: 'מסעדות' })).toEqual([
      { date: '2026-11-29', desc: 'חנות לדוגמה', amount: 100, type: 'expense', refund: false, branch: 'מסעדות', category: null, month: '2026-11', section: '0/' }
    ]);
  });

  it('uses the purchase amount while the charge is still pending, one payment at a time', () => {
    expect(rows({ A: 46355, B: 'א', C: 40 })[0].amount).toBe(40);
    expect(rows({ A: 46355, B: 'א', C: 300, G: 'תשלום 1 מתוך 3' })[0].amount).toBe(100);
  });

  it('marks refunds and skips totals and notes', () => {
    const out = rows({ A: 46355, B: 'א', C: -25, D: -25 }, { B: 'סה"כ', D: 500 }, { A: 'הערה כללית' });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ refund: true, amount: 25 });
  });

  it('returns nothing for a sheet that is not a card statement', () => {
    expect(parseCardRows([{ A: 'שם', B: 'כתובת' }, { A: 'x', B: 'y' }])).toBeNull();
  });

  it('files every row under the charge month written above the table', () => {
    const out = parseCardRows([{ A: 'עסקאות לחיוב ב-02/12/2026' }, HEAD, { A: '05/11/2026', B: 'א', D: 10 }, { A: '20/08/2026', B: 'ב', D: 20 }]);
    expect(out.transactions.map(t => t.month)).toEqual(['2026-12', '2026-12']);
    expect(out.needsMonth).toBe(false);
  });

  it('asks for the month when purchases of several months have no charge date', () => {
    expect(parseCardRows([HEAD, { A: '05/11/2026', B: 'א', D: 10 }, { A: '20/08/2026', B: 'ב', D: 20 }]).needsMonth).toBe(true);
  });

  it('separates cards by their number', () => {
    const out = parseCardRows([{ ...HEAD, H: '4 ספרות אחרונות של כרטיס האשראי' }, { A: '05/11/2026', B: 'א', D: 10, H: 1111 }, { A: '06/11/2026', B: 'ב', D: 20, H: 2222 }]);
    expect(new Set(out.transactions.map(t => t.section)).size).toBe(2);
  });

  it('leaves out and counts rows in foreign currency or with an unreadable date', () => {
    const out = parseCardRows([{ ...HEAD, H: 'מטבע חיוב' }, { A: '05/11/2026', B: 'א', D: 10, H: '$' }, { A: '06/11/2026', B: 'ב', D: '1,020.50 ₪', H: '₪' }, { A: '06/13/2026', B: 'ג', D: 5, H: '₪' }]);
    expect(out.transactions.map(t => t.amount)).toEqual([1020.5]);
    expect(out.skipped).toBe(2);
  });

  it('compares the rows with the printed total', () => {
    const list = [{ A: '05/11/2026', B: 'א', D: 10 }, { A: '06/11/2026', B: 'ב', D: 20 }];
    expect(parseCardRows([HEAD, ...list, { A: 'סה"כ', D: 30 }])).toMatchObject({ offTotal: false, transactions: [{ verified: true }, { verified: true }] });
    expect(parseCardRows([HEAD, ...list, { A: 'סה"כ', D: 35 }]).offTotal).toBe(true);
  });

  it('refuses a small file that unpacks to a huge one', async () => {
    await expect(readXlsx(zip({ 'xl/sharedStrings.xml': 'a'.repeat(41_000_000) }))).rejects.toThrow('גדול מדי');
  });

  it('reads broken markup quickly', async () => {
    const start = Date.now();
    await readXlsx(zip({ 'xl/sharedStrings.xml': '<si>'.repeat(200000), 'xl/worksheets/sheet1.xml': '<row><c r="A1"><v '.repeat(100000) }));
    expect(Date.now() - start).toBeLessThan(4000);
  });

  it('opens a real xlsx container', async () => {
    const buffer = zip({
      'xl/sharedStrings.xml': '<sst><si><t>בנץ &amp; בניו</t></si></sst>',
      'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"/><c r="C1"><v>12.5</v></c></row></sheetData></worksheet>'
    });
    expect((await readXlsx(buffer))[0]).toEqual({ A: 'בנץ & בניו', C: 12.5 });
  });
});
