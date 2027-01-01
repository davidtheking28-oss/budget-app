import { describe, it, expect } from 'vitest';
import { computeCategoryAverages, computeCashflowSummary, looksLikeCardCharge, dropRepeatedAcrossFiles, excludeCardTotals, computeExpenseTypeBreakdown, computeMappingRows, mortgageMappingAmount } from './mappingMath.js';

describe('computeCategoryAverages', () => {
  it('averages a category over 3 full months', () => {
    const transactions = [
      { source_month: '2026-01', category: 'מזון לבית', amount: 900 },
      { source_month: '2026-02', category: 'מזון לבית', amount: 1100 },
      { source_month: '2026-03', category: 'מזון לבית', amount: 1000 }
    ];
    const { averages, monthsCovered } = computeCategoryAverages(transactions);
    expect(monthsCovered).toBe(3);
    expect(averages['מזון לבית']).toBeCloseTo(1000);
  });

  it('averages over 2 months when only 2 are present', () => {
    const transactions = [
      { source_month: '2026-01', category: 'דלק וחניה', amount: 200 },
      { source_month: '2026-02', category: 'דלק וחניה', amount: 400 }
    ];
    const { averages, monthsCovered } = computeCategoryAverages(transactions);
    expect(monthsCovered).toBe(2);
    expect(averages['דלק וחניה']).toBe(300);
  });

  it('divides by total months present even for a category missing from one month', () => {
    const transactions = [
      { source_month: '2026-01', category: 'בריאות', amount: 300 },
      { source_month: '2026-02', category: 'מזון לבית', amount: 500 },
      { source_month: '2026-03', category: 'בריאות', amount: 300 }
    ];
    const { averages, monthsCovered } = computeCategoryAverages(transactions);
    expect(monthsCovered).toBe(3);
    expect(averages['בריאות']).toBeCloseTo(200);
  });

  it('treats two files tagged with the same month as one month for averaging', () => {
    const transactions = [
      { source_month: '2026-06', category: 'פארם', amount: 100 },
      { source_month: '2026-06', category: 'פארם', amount: 50 }
    ];
    const { averages, monthsCovered } = computeCategoryAverages(transactions);
    expect(monthsCovered).toBe(1);
    expect(averages['פארם']).toBe(150);
  });

  it('returns empty averages for empty input without dividing by zero', () => {
    const { averages, monthsCovered } = computeCategoryAverages([]);
    expect(averages).toEqual({});
    expect(monthsCovered).toBe(1);
  });

  it('excludes income transactions from category averages', () => {
    const transactions = [
      { source_month: '2026-01', category: 'שכר', amount: 8000, type: 'income' },
      { source_month: '2026-01', category: 'מזון לבית', amount: 900, type: 'expense' }
    ];
    const { averages } = computeCategoryAverages(transactions);
    expect(averages['שכר']).toBeUndefined();
    expect(averages['מזון לבית']).toBe(900);
  });
});

describe('computeCashflowSummary', () => {
  it('averages income, expense and savings across months present', () => {
    const transactions = [
      { source_month: '2026-01', amount: 8000, type: 'income', category: 'שכר' },
      { source_month: '2026-01', amount: 900, type: 'expense', category: 'מזון לבית' },
      { source_month: '2026-01', amount: 500, type: 'expense', category: 'הוראת קבע לחסכון' },
      { source_month: '2026-02', amount: 8000, type: 'income', category: 'שכר' },
      { source_month: '2026-02', amount: 1300, type: 'expense', category: 'מזון לבית' },
      { source_month: '2026-02', amount: 500, type: 'expense', category: 'הוראת קבע לחסכון' }
    ];
    const s = computeCashflowSummary(transactions);
    expect(s.monthsCovered).toBe(2);
    expect(s.income).toBe(8000);
    expect(s.expense).toBe(1600);
    expect(s.savings).toBe(500);
    expect(s.netInAccount).toBe(6400);
    expect(s.netExcludingSavings).toBe(6900);
    expect(s.hasIncomeData).toBe(true);
  });

  it('treats transactions with no type as expense, for mappings saved before income capture existed', () => {
    const transactions = [
      { source_month: '2026-01', amount: 900, category: 'מזון לבית' }
    ];
    const s = computeCashflowSummary(transactions);
    expect(s.income).toBe(0);
    expect(s.expense).toBe(900);
    expect(s.hasIncomeData).toBe(false);
  });

  it('returns zeroes for empty input without dividing by zero', () => {
    const s = computeCashflowSummary([]);
    expect(s.monthsCovered).toBe(1);
    expect(s.income).toBe(0);
    expect(s.expense).toBe(0);
    expect(s.netInAccount).toBe(0);
  });
});

describe('card charge double counting', () => {
  it('detects bank lines that charge a credit card', () => {
    expect(looksLikeCardCharge({ type: 'expense', desc: 'חיוב כרטיס אשראי ישראכרט' })).toBe(true);
    expect(looksLikeCardCharge({ type: 'expense', desc: 'שופרסל דיל' })).toBe(false);
    expect(looksLikeCardCharge({ type: 'income', desc: 'כרטיס אשראי זיכוי' })).toBe(false);
  });

  it('skips excluded transactions in both summaries', () => {
    const transactions = [
      { type: 'expense', category: 'שונות', amount: 1000, source_month: '2026-01', excluded: true },
      { type: 'expense', category: 'מזון לבית', amount: 400, source_month: '2026-01' }
    ];
    expect(computeCategoryAverages(transactions).averages).toEqual({ 'מזון לבית': 400 });
    expect(computeCashflowSummary(transactions).expense).toBe(400);
  });
});

describe('computeExpenseTypeBreakdown', () => {
  it('counts savings once and preserves the category total', () => {
    const parts = computeExpenseTypeBreakdown({ 'דיור': 4000, 'מזון לבית': 1200, 'הוראת קבע לחסכון': 500 });
    expect(parts).toEqual([{ name: 'קבועות', value: 4000 }, { name: 'משתנות', value: 1200 }, { name: 'חיסכון', value: 500 }]);
    expect(parts.reduce((sum, part) => sum + part.value, 0)).toBe(5700);
  });
  it('handles mappings without savings and empty mappings', () => {
    expect(computeExpenseTypeBreakdown({ 'דיור': 100, 'שונות': 20 })).toEqual([{ name: 'קבועות', value: 100 }, { name: 'משתנות', value: 20 }]);
    expect(computeExpenseTypeBreakdown({})).toEqual([]);
  });
});

describe('manual mapping lines', () => {
  it('divides a manual variable-expense amount by 3 and keeps other manual amounts monthly', () => {
    const transactions = [
      { type: 'expense', category: 'מזון לבית', amount: 1000, source_month: '2026-01' },
      { type: 'expense', category: 'מזון לבית', amount: 1000, source_month: '2026-02' },
      { manual: true, type: 'expense', category: 'שונות', amount: 300, source_month: 'manual' },
      { manual: true, type: 'income', category: 'שכר', amount: 9000, source_month: 'manual' }
    ];
    const { averages, monthsCovered } = computeCategoryAverages(transactions);
    expect(monthsCovered).toBe(2);
    expect(averages['מזון לבית']).toBe(1000);
    expect(averages['שונות']).toBe(100);
    const cf = computeCashflowSummary(transactions);
    expect(cf.income).toBe(3000);
    expect(cf.expense).toBe(1100);
  });

  it('works with manual lines only', () => {
    const transactions = [{ manual: true, type: 'income', category: 'שכר', amount: 8000, source_month: 'manual' }];
    expect(computeCashflowSummary(transactions).income).toBeCloseTo(2666.67, 1);
    expect(computeCashflowSummary(transactions).hasIncomeData).toBe(true);
  });
});

describe('manual amounts in variable categories', () => {
  it('treats the typed amount as a three month total', () => {
    const transactions = [
      { manual: true, id: 1, type: 'expense', category: 'מזומן ללא מעקב', amount: 3200, source_month: 'manual' },
      { manual: true, id: 2, type: 'expense', category: 'מזומן ללא מעקב', amount: 400, source_month: 'manual' }
    ];
    expect(computeCategoryAverages(transactions).averages['מזומן ללא מעקב']).toBeCloseTo(1200);
    expect(computeCashflowSummary(transactions).expense).toBeCloseTo(1200);
    const row = computeMappingRows(transactions).expense.find(r => r.id === 1);
    expect(row.amount).toBeCloseTo(1066.67, 1);
    expect(row.raw).toBe(3200);
  });

  it('leaves fixed and savings manual amounts monthly and divides income by 3', () => {
    const transactions = [
      { manual: true, id: 1, type: 'expense', category: 'חשמל', amount: 300, source_month: 'manual' },
      { manual: true, id: 2, type: 'expense', category: 'הוראת קבע לחסכון', amount: 600, source_month: 'manual' },
      { manual: true, id: 3, type: 'income', category: 'שכר', amount: 9000, source_month: 'manual' }
    ];
    const { averages } = computeCategoryAverages(transactions);
    expect(averages['חשמל']).toBe(300);
    expect(averages['הוראת קבע לחסכון']).toBe(600);
    expect(computeCashflowSummary(transactions).income).toBe(3000);
  });
});

describe('computeMappingRows', () => {
  it('splits statement averages from editable manual rows', () => {
    const rows = computeMappingRows([
      { type: 'income', category: 'שכר', amount: 8000, source_month: '2026-01' },
      { type: 'income', category: 'שכר', amount: 10000, source_month: '2026-02' },
      { type: 'expense', category: 'מזון לבית', amount: 2000, source_month: '2026-01' },
      { manual: true, id: 7, type: 'expense', category: 'חשמל', desc: '', amount: 350, source_month: 'manual' }
    ]);
    expect(rows.income).toEqual([{ key: 's:income:שכר', category: 'שכר', amount: 9000, manual: false }]);
    expect(rows.expense.find(r => r.category === 'מזון לבית').amount).toBe(1000);
    expect(rows.expense.find(r => r.manual)).toMatchObject({ id: 7, category: 'חשמל', amount: 350 });
  });
});

describe('mortgage and card synchronization', () => {
  it('uses the recorded monthly mortgage unless hidden', () => {
    expect(mortgageMappingAmount({ mortgage_scenario: { monthly: '4500' } }, [])).toBe(4500);
    expect(mortgageMappingAmount({ mortgage_scenario: { monthly: 4500, hidden: true } }, [])).toBe(0);
  });
  it('does not duplicate an existing mortgage payment', () => {
    const data = { mortgage_scenario: { monthly: 4500 } };
    expect(mortgageMappingAmount(data, [{ type: 'expense', category: 'משכנתא', amount: 4500 }])).toBe(0);
    expect(mortgageMappingAmount(data, [{ type: 'expense', category: 'שונות', desc: 'תשלום משכנתא', amount: 4500 }])).toBe(0);
    expect(mortgageMappingAmount(data, [{ type: 'expense', category: 'ביטוחים', desc: 'ביטוח משכנתא', amount: 100 }])).toBe(4500);
    expect(mortgageMappingAmount(data, [{ type: 'expense', category: 'משכנתא', excluded: true }])).toBe(4500);
  });
  it('recognizes spaced card charges that must not be counted as purchases twice', () => {
    expect(looksLikeCardCharge({ type: 'expense', desc: 'חיוב ויזה' })).toBe(true);
    expect(looksLikeCardCharge({ type: 'expense', desc: 'חיוב כאל' })).toBe(true);
  });
});

describe('mapping monthly row consistency', () => {
  it('keeps financial guidance monthly like its editable table label', () => {
    const transactions = [{ manual: true, id: 1, type: 'expense', category: 'ליווי פיננסי', amount: 450, source_month: 'manual' }];
    expect(computeMappingRows(transactions).expense[0].amount).toBe(450);
    expect(computeCategoryAverages(transactions).averages['ליווי פיננסי']).toBe(450);
    expect(computeCashflowSummary(transactions).expense).toBe(450);
    expect(computeCashflowSummary(transactions).savings).toBe(0);
  });

  it('keeps automatically supplied monthly amounts precise through annualization', () => {
    const transactions = [{ manual: true, auto: true, id: 1, type: 'expense', category: 'הוצאות שנתיות (חלק חודשי)', amount: 1000 / 12, source_month: 'manual' }];
    expect(computeCashflowSummary(transactions).expense * 12).toBeCloseTo(1000, 10);
    expect(computeMappingRows(transactions).expense[0].amount * 12).toBeCloseTo(1000, 10);
  });

  it('reconciles mixed statement and manual rows with totals and savings', () => {
    const transactions = [
      { type: 'income', amount: 9000, category: 'שכר', source_month: '2026-01' },
      { type: 'income', amount: 12000, category: 'שכר', source_month: '2026-02' },
      { type: 'expense', amount: 900, category: 'מזון לבית', source_month: '2026-01' },
      { type: 'expense', amount: 1200, category: 'מזון לבית', source_month: '2026-02' },
      { manual: true, type: 'income', amount: 3000, category: 'מילואים' },
      { manual: true, type: 'expense', amount: 900, category: 'שונות' },
      { manual: true, type: 'expense', amount: 500, category: 'הוראת קבע לחסכון' },
      { manual: true, type: 'expense', amount: 450, category: 'ליווי פיננסי' },
      { type: 'expense', amount: 99999, category: 'שונות', source_month: '2026-01', excluded: true }
    ];
    const summary = computeCashflowSummary(transactions);
    const rows = computeMappingRows(transactions);
    expect(summary.income).toBe(11500);
    expect(summary.expense).toBe(2300);
    expect(summary.netInAccount).toBe(9200);
    expect(summary.netExcludingSavings).toBe(9700);
    expect(rows.income.reduce((sum, row) => sum + row.amount, 0)).toBe(summary.income);
    expect(rows.expense.reduce((sum, row) => sum + row.amount, 0)).toBe(summary.expense);
    expect(computeExpenseTypeBreakdown(computeCategoryAverages(transactions).averages).reduce((sum, part) => sum + part.value, 0)).toBe(summary.expense);
  });
});

describe('statement cleanup', () => {
  it('drops a statement uploaded twice but keeps two real identical purchases', () => {
    const row = file => ({ date: '2026-11-01', desc: 'x', amount: 15, type: 'expense', source_month: '2026-11', file });
    expect(dropRepeatedAcrossFiles([row(1), row(1), row(2), row(2)])).toHaveLength(2);
  });
  it('excludes the card total from the bank page only when that month has a card file', () => {
    const total = { doc: 'bank', desc: 'כאל', type: 'expense', amount: 50, source_month: '2026-11' };
    expect(excludeCardTotals([total])[0].excluded).toBeUndefined();
    expect(excludeCardTotals([total, { doc: 'card', desc: 'y', type: 'expense', amount: 50, source_month: '2026-11' }])[0].excluded).toBe(true);
    expect(excludeCardTotals([{ ...total, desc: 'ביטוח ישראכרט' }, { doc: 'card', source_month: '2026-11' }])[0].excluded).toBeUndefined();
  });
});

describe('card charges matched to their statement', () => {
  const lump = (amount, month = '2026-12') => ({ doc: 'bank', desc: 'הרשאה ישראכרט', type: 'expense', amount, source_month: month, file: 'b' });
  const buy = (amount, file = 'c') => ({ doc: 'card', desc: 'חנות', type: 'expense', amount, source_month: '2026-12', file });
  const skipped = rows => excludeCardTotals(rows).filter(t => t.excluded).map(t => t.amount);

  it('drops only the charge whose statement was uploaded', () => {
    expect(skipped([lump(150), lump(80), buy(100), buy(50)])).toEqual([150]);
  });

  it('finds the charge of last month purchases in the following month', () => {
    expect(skipped([lump(100, '2027-01'), lump(80), buy(100)])).toEqual([100]);
  });

  const counted = rows => excludeCardTotals(rows).filter(t => !t.excluded).reduce((sum, t) => sum + t.amount, 0);

  it('keeps the month total right when the statement is partial', () => {
    const rows = [lump(150), lump(80), buy(100)];
    expect(skipped(rows)).toEqual([150]);
    expect(counted(rows)).toBe(230);
    expect(excludeCardTotals(rows).find(t => t.gap)).toMatchObject({ amount: 50, category: 'אשראי ללא פירוט', source_month: '2026-12' });
    expect(excludeCardTotals(rows)[0].inexact).toBe(true);
  });

  it('counts a charge of the following month once even without an exact match', () => {
    expect(counted([lump(120, '2027-01'), buy(100)])).toBe(120);
  });

  it('matches each statement by itself, also when one is partial', () => {
    expect(skipped([lump(100), lump(500), buy(100, 'c'), buy(300, 'd')])).toEqual([100, 500]);
    expect(counted([lump(100), lump(500), buy(100, 'c'), buy(300, 'd')])).toBe(600);
  });

  it('adds up screenshots of the same card', () => {
    const rows = [lump(150), lump(90), buy(100, 'c'), buy(50, 'd'), buy(90, 'e')];
    expect(skipped(rows)).toEqual([150, 90]);
    expect(excludeCardTotals(rows).some(t => t.gap || t.inexact)).toBe(false);
  });

  it('matches two cards inside one file and two equal charges separately', () => {
    expect(skipped([lump(100), lump(60), { ...buy(100), section: '0' }, { ...buy(60), section: '1' }])).toEqual([100, 60]);
    expect(skipped([lump(100), lump(100), buy(100, 'c'), buy(100, 'd')])).toEqual([100, 100]);
  });

  it.each(['מקס', 'הו"ק מקס', 'כ.א.ל', 'כא"ל', 'ויזה', 'אמקס', 'יורוקרד', 'מאסטרקארד', 'חיוב כרטיס 1234'])('recognizes %s as a card charge', desc => {
    expect(looksLikeCardCharge({ type: 'expense', desc })).toBe(true);
  });
  it.each(['MAX STOCK חיפה', 'הלוואה מקס איט', 'הלוואת ישראכרט', 'החזר הלואת כאל', 'CAL SUPERMARKET', 'MAX BRENNER תל אביב', 'דמי כרטיס אשראי'])('does not take %s for a card charge', desc => {
    expect(looksLikeCardCharge({ type: 'expense', desc })).toBe(false);
  });
});

describe('overlapping files', () => {
  const row = (desc, file, extra) => ({ doc: 'bank', date: '2026-11-01', desc, amount: 15, type: 'expense', source_month: '2026-11', file, ...extra });

  it('counts a row once when one copy has no balance or a slightly different name', () => {
    const out = dropRepeatedAcrossFiles([row('חברת החשמל', 1), row('חברת החשמ', 2, { balance: 500 })]);
    expect(out).toHaveLength(1);
    expect(out[0].balance).toBe(500);
  });
  it('counts a row that repeats on two pages of one file once', () => {
    expect(dropRepeatedAcrossFiles([row('א', 1, { page: 0, balance: 85 }), row('א', 1, { page: 1, balance: 85 })])).toHaveLength(1);
    expect(dropRepeatedAcrossFiles([row('א', 1, { page: 0 }), row('א', 1, { page: 1 })])).toHaveLength(2);
  });
  it('keeps different payments of the same amount and day', () => {
    expect(dropRepeatedAcrossFiles([row('חברת החשמל', 1), row('עיריית חולון', 2)])).toHaveLength(2);
    expect(dropRepeatedAcrossFiles([row('שיק 1001', 1), row('שיק 1002', 2)])).toHaveLength(2);
    expect(dropRepeatedAcrossFiles([row('א', 1, { balance: 100 }), row('א', 2, { balance: 85 })])).toHaveLength(2);
  });
  it('keeps payments of different months and equal purchases on two cards', () => {
    const card = (desc, file, month = '2026-11') => ({ doc: 'card', exact: true, date: '2026-10-01', desc, amount: 15, type: 'expense', source_month: month, file });
    expect(dropRepeatedAcrossFiles([card('ריהוט', 1), card('ריהוט', 2, '2026-12')])).toHaveLength(2);
    const first = ['אוטובוס', 'קפה דוגמה', 'חנות ספרים'].map(d => card(d, 1));
    expect(dropRepeatedAcrossFiles([...first, card('אוטובוס', 2), card('מאפייה כפרית', 2), card('גלידרייה', 2)])).toHaveLength(6);
    expect(dropRepeatedAcrossFiles([...first, ...first.map(t => ({ ...t, file: 2 }))])).toHaveLength(3);
  });
});
