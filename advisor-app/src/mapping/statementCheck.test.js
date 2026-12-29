import { describe, it, expect } from 'vitest';
import { cardChargesWithoutDetail, checkStatements, fixDirections } from './statementCheck.js';
import { dropRepeatedAcrossFiles } from './mappingMath.js';

const tx = (date, amount, balance, desc = 'תנועה', file = 1) => ({ date, desc, amount: Math.abs(amount), type: amount > 0 ? 'income' : 'expense', balance, doc: 'bank', source_month: date.slice(0, 7), file });
const page = [tx('2026-08-19', -100, 900), tx('2026-08-10', -50, 1000), tx('2026-08-03', 400, 1050), tx('2026-08-02', 150, 650)];

describe('statement balance check', () => {
  it('finds no gap when every balance follows from the previous one', () => {
    expect(checkStatements(page)).toMatchObject({ count: 4, from: '2026-08-02', to: '2026-08-19', gaps: [] });
  });

  it('connects two screenshots and reports the hole when one is missing', () => {
    const later = [tx('2026-09-08', -20, 880)];
    expect(checkStatements([...later, ...page]).gaps).toEqual([]);
    const far = [tx('2026-10-08', -20, 480)];
    expect(checkStatements([...far, ...page]).gaps).toEqual([{ from: '2026-08-19', to: '2026-10-08', net: -400 }]);
  });

  it('reports a misread amount', () => {
    expect(checkStatements([page[0], { ...page[1], amount: 58 }, page[2], page[3]]).gaps.length).toBeGreaterThan(0);
  });

  it('corrects a wrong direction from the balances, in either order', () => {
    const wrong = page.map((t, i) => (i === 2 ? { ...t, type: 'expense', category: 'שונות' } : t));
    expect(fixDirections(wrong)[2]).toMatchObject({ type: 'income', category: null });
    expect(fixDirections([...wrong].reverse())[1].type).toBe('income');
    expect(fixDirections(page)).toEqual(page);
  });

  it('counts a row seen in two overlapping screenshots once even if its name was read differently', () => {
    expect(dropRepeatedAcrossFiles([...page, { ...page[3], desc: 'תנוע', file: 2 }])).toHaveLength(4);
  });

  it('checks a bank that prints one balance per day', () => {
    const day = (date, amount, day_balance) => ({ ...tx(date, amount, undefined), day_balance });
    const rows = [day('2026-11-01', -8.8, 991.2), day('2026-10-22', 260, 1000), day('2026-10-22', -1000, 1000), day('2026-10-20', 40, 1740)];
    expect(checkStatements(rows)).toMatchObject({ count: 4, gaps: [] });
    expect(checkStatements(rows.filter(t => t.amount !== 260)).gaps).toEqual([{ from: '2026-10-20', to: '2026-10-22', net: 260 }]);
  });

  it('sums card charges that came without a breakdown', () => {
    expect(cardChargesWithoutDetail([tx('2026-08-10', -500, 1, 'לאומי ויזה'), tx('2026-08-11', -20, 1, 'חשמל')])).toEqual({ count: 1, total: 500 });
  });
});
