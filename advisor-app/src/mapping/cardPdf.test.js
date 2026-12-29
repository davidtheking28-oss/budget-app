import { describe, it, expect } from 'vitest';
import { linesOf, parseCardLines } from './cardPdf.js';

const at = (y, ...cells) => cells.map(([right, str]) => ({ str, width: str.length * 5, transform: [1, 0, 0, 1, right - str.length * 5, y] }));
const header = y => at(y, [530, 'תאריך'], [485, 'כרטיס'], [450, 'שם'], [430, 'בית'], [410, 'עסק'], [360, 'ענף'], [310, 'סכום'], [270, 'סכום'], [225, 'פירוט']);
const total = (y, amount) => at(y, [530, 'סה"כ'], [500, 'חיוב'], [470, 'לתאריך'], [430, '02/12/26'], [270, amount]);
const row = (y, date, name, branch, deal, charge) => at(y, [530, date], ...name.map((w, i) => [450 - i * 40, w]), [360, branch], [310, deal], [270, charge]);
const parse = (...lines) => parseCardLines(linesOf(lines.flat()));

describe('card statement text', () => {
  it('reads merchants, branch and the amount charged this month', () => {
    const out = parse(header(500), row(490, '05/11/26', ['חנות', 'לדוגמה'], 'ביגוד', '1,200.00', '100.00'), row(480, '06/11/26', ['SHOP', 'TEST'], 'שונות', '50.50', '50.50'), total(470, '150.50'));
    expect(out.statement_month).toBe('2026-12');
    expect(out.transactions.map(t => [t.date, t.desc, t.amount, t.branch, t.month])).toEqual([
      ['2026-11-05', 'חנות לדוגמה', 100, 'ביגוד', '2026-12'],
      ['2026-11-06', 'TEST SHOP', 50.5, 'שונות', '2026-12']
    ]);
  });

  it('subtracts refunds and marks them', () => {
    const out = parse(header(500), row(490, '05/11/26', ['חנות'], 'ביגוד', '100.00', '100.00'), row(480, '06/11/26', ['חנות'], 'ביגוד', '-30.00', '-30.00'), total(470, '70.00'));
    expect(out.transactions[1]).toMatchObject({ amount: 30, refund: true });
  });

  it('refuses a page whose rows do not add up to the billed total', () => {
    expect(parse(header(500), row(490, '05/11/26', ['חנות'], 'ביגוד', '100.00', '100.00'), total(470, '130.00'))).toBeNull();
  });

  it('refuses a page without a total or without a table', () => {
    expect(parse(header(500), row(490, '05/11/26', ['חנות'], 'ביגוד', '100.00', '100.00'))).toBeNull();
    expect(parse(at(500, [530, 'שלום']))).toBeNull();
  });
});
