import { describe, it, expect } from 'vitest';
import { cardChargesWithoutDetail, checkStatements, combineStatements, countInternal, fixDirections, internalTransfers } from './statementCheck.js';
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

  it('corrects the oldest row of a page once an earlier page shows its balance', () => {
    const later = { ...page[3], type: 'expense', category: 'שונות' };
    const earlier = [tx('2026-08-01', -30, 500, 'x', 2)];
    const out = combineStatements([], [...page.slice(0, 3), later, ...earlier], t => ({ ...t, category: 'חדש' }));
    expect(out.find(t => t.balance === 650)).toMatchObject({ type: 'income', category: 'חדש' });
    expect(combineStatements([], [tx('2026-08-01', 100, 600), tx('2026-08-01', 100, 500)]).map(t => t.type)).toEqual(['income', 'income']);
  });

  describe('transfers between two accounts of the client', () => {
    const row = (date, amount, balance, desc, file) => ({ ...tx(date, amount, balance, desc, file), category: amount > 0 ? 'אחר' : 'שונות' });
    const a = (desc = 'העברה באינטרנט') => [row('2026-08-01', -100, 9000, 'חשמל', 1), row('2026-08-10', -3000, 6000, desc, 1), row('2026-08-20', -50, 5950, 'מים', 1)];
    const b = (date = '2026-08-11', desc = 'העברה מחשבון אחר', amount = 3000) => [row('2026-08-02', -10, 500, 'עמלה', 2), row(date, amount, 500 + amount, desc, 2), row('2026-08-22', -20, 480 + amount, 'עמלה', 2)];
    const left = rows => rows.filter(t => t.excluded).map(t => t.amount);

    it('leaves both sides out and shows them as one pair', () => {
      const out = combineStatements([], [...a(), ...b()]);
      expect(left(out)).toEqual([3000, 3000]);
      expect(internalTransfers(out)).toMatchObject([{ out: { date: '2026-08-10' }, in: { date: '2026-08-11' } }]);
    });

    it('keeps counting anything that is not clearly the same money', () => {
      expect(left(combineStatements([], [...a(), ...b('2026-08-16')]))).toEqual([]);
      expect(left(combineStatements([], [...a(), ...b('2026-08-11', 'העברה מחשבון אחר', 2999)]))).toEqual([]);
      expect(left(combineStatements([], [...a(), ...b('2026-08-11', 'משכורת')]))).toEqual([]);
      expect(left(combineStatements([], [...a('ביט'), ...b()]))).toEqual([]);
      expect(left(combineStatements([], [...a().map(t => (t.amount === 3000 ? { ...t, category: 'דיור' } : t)), ...b()]))).toEqual([]);
      expect(left(combineStatements([], [row('2026-08-10', -3000, 6000, 'העברה', 1), row('2026-08-11', 3000, 9000, 'העברה', 1)]))).toEqual([]);
    });

    it('finds the pair when the second account is added later, and respects a pair that was returned', () => {
      const first = combineStatements([], a());
      const both = combineStatements(first, b());
      expect(left(both)).toEqual([3000, 3000]);
      const returned = both.map(t => (t.internal ? { ...countInternal(t), keep_counted: true } : t));
      expect(left(combineStatements(returned, []))).toEqual([]);
      expect(left(combineStatements(both, []))).toEqual([3000, 3000]);
    });

    it('matches each side once', () => {
      const twice = [...a(), row('2026-08-21', -3000, 2950, 'העברה באינטרנט', 1)];
      expect(left(combineStatements([], [...twice, ...b()]))).toHaveLength(2);
    });
  });

  it('says how many rows had no balance to check', () => {
    expect(checkStatements([...page, tx('2026-08-04', -5, undefined)])).toMatchObject({ count: 4, unchecked: 1, accounts: 1, firsts: [{ date: '2026-08-02' }] });
  });

  const second = [tx('2026-08-04', -200, 7800, 'ב', 2), tx('2026-08-12', 1000, 8800, 'ב', 2), tx('2026-08-20', -300, 8500, 'ב', 2)];

  it('checks two accounts separately, also when a later page continues one of them', () => {
    const more = [tx('2026-09-02', -20, 880, 'א', 3), tx('2026-09-03', -500, 8000, 'ב', 4)];
    expect(checkStatements([...page, ...second, ...more])).toMatchObject({ count: 9, accounts: 2, gaps: [] });
    expect(checkStatements([...second, ...page]).firsts.map(t => t.date)).toEqual(['2026-08-02', '2026-08-04']);
  });

  it('still finds a missing row and a misread amount inside each of two accounts', () => {
    expect(checkStatements([...page, second[0], second[2]])).toMatchObject({ gaps: [{ from: '2026-08-04', to: '2026-08-20', net: 1000 }] });
    expect(checkStatements([...page.filter(t => t.amount !== 50), ...second])).toMatchObject({ accounts: 2, gaps: [{ from: '2026-08-03', to: '2026-08-19', net: -50 }] });
  });

  it('does not take a hole in one account for a second account', () => {
    const later = [tx('2026-08-25', -20, 480, 'x', 2), tx('2026-08-28', -30, 450, 'x', 2)];
    expect(checkStatements([...page, ...later])).toMatchObject({ accounts: 1, gaps: [{ from: '2026-08-19', to: '2026-08-25', net: -400, separate: true }] });
  });

  it('keeps the daily balances of two accounts apart', () => {
    const day = (date, amount, day_balance, file) => ({ ...tx(date, amount, undefined, 'עמלה', file), day_balance });
    const rows = [day('2026-10-20', 40, 1740, 1), day('2026-10-22', -8.8, 1731.2, 1), day('2026-10-24', -10, 1721.2, 1), day('2026-10-21', 100, 500, 2), day('2026-10-22', -8.8, 491.2, 2), day('2026-10-23', -10, 481.2, 2)];
    expect(dropRepeatedAcrossFiles(rows)).toHaveLength(6);
    expect(checkStatements(rows)).toMatchObject({ count: 6, accounts: 2, gaps: [] });
  });

  it('recomputes the card match when a missing statement is added later', () => {
    const charge = { ...tx('2026-12-02', -300, undefined, 'ישראכרט', 'b'), file: 'b' };
    const buy = (amount, file) => ({ doc: 'card', date: '2026-11-10', desc: 'חנות ' + file, amount, type: 'expense', source_month: '2026-12', file });
    const first = combineStatements([], [charge, buy(100, 'c')]);
    expect(first.find(t => t.gap).amount).toBe(200);
    const second = combineStatements(first, [buy(200, 'd')]);
    expect(second.some(t => t.gap || t.inexact)).toBe(false);
    expect(second.filter(t => !t.excluded).reduce((sum, t) => sum + t.amount, 0)).toBe(300);
  });

  it('sums card charges that came without a breakdown', () => {
    expect(cardChargesWithoutDetail([tx('2026-08-10', -500, 1, 'לאומי ויזה'), tx('2026-08-11', -20, 1, 'חשמל')])).toEqual({ count: 1, total: 500 });
  });
});
